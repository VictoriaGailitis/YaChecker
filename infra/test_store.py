"""One isolated real PostgreSQL cluster and a loopback Moto S3 server. Python 3.12."""
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache' / 'store-test'
sys.path[:0] = [str(ROOT / 'infra'), str(CACHE), str(ROOT / '.cache/temporal/packages')]
from store import Storage, digest


@contextmanager
def cluster(base):
    # Do not call get_server() or connect to an existing server. Use this wheel's
    # binaries with an explicit fresh directory, local bind and a random database role.
    import psycopg
    pg = CACHE / 'pgserver/pginstall/bin'
    data = base / 'pgdata'
    auth = base / 'password'
    password = secrets.token_hex(30)
    role = 'gc_' + secrets.token_hex(6)
    auth.write_text(password + '\n', encoding='ascii')
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]

    def cmd(name, *args):
        exe = pg / (name + ('.exe' if os.name == 'nt' else ''))
        # A Win32 postgres process may inherit pg_ctl's stdout pipe. Use a file so
        # waiting for pg_ctl never waits for the lifetime of the postmaster.
        logfile = base / (name + '.log')
        with logfile.open('ab') as output:
            result = subprocess.run([str(exe), '-D', str(data), *args], cwd=base,
                                    stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT,
                                    timeout=30, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if result.returncode:
            raise RuntimeError(logfile.read_bytes().decode('utf-8', 'replace')[-1800:])

    cmd('initdb', '--no-locale', '-E', 'UTF8', '--no-sync', '--auth=scram-sha-256',
        '--username=' + role, '--pwfile=' + str(auth))
    auth.unlink()
    try:
        cmd('pg_ctl', '-l', str(base / 'server.log'), '-w', '-t', '15', '-o',
            f'-h 127.0.0.1 -p {port} -c shared_buffers=12MB -c max_connections=12 -c jit=off', 'start')
        dsn = f'postgresql://{role}:{password}@127.0.0.1:{port}/postgres?sslmode=disable&connect_timeout=4'
        with psycopg.connect(dsn) as connection:
            location, version = connection.execute("SELECT current_setting('data_directory'), current_setting('server_version')").fetchone()
            if Path(location).resolve() != data.resolve():
                raise RuntimeError('Unexpected cluster directory')
        os.environ['GAMECHECK_DSN'] = dsn
        yield version
    finally:
        if (data / 'postmaster.pid').exists():
            cmd('pg_ctl', '-m', 'fast', '-w', '-t', '15', 'stop')


@contextmanager
def object_store():
    import boto3
    import moto
    from moto.moto_server.werkzeug_app import create_backend_app
    from werkzeug.serving import make_server, WSGIRequestHandler

    class Quiet(WSGIRequestHandler):
        def log_request(self, *args, **kwargs):
            pass

    server = make_server('127.0.0.1', 0, create_backend_app('s3'), request_handler=Quiet)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        endpoint = 'http://127.0.0.1:' + str(server.server_port)
        bucket = 'test-' + secrets.token_hex(8)
        os.environ.update(GAMECHECK_S3=endpoint, GAMECHECK_BUCKET=bucket)
        s3 = boto3.client('s3', endpoint_url=endpoint)
        s3.create_bucket(Bucket=bucket)
        try:
            yield moto.__version__
        finally:
            s3.close()
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()


def exercise(base):
    store = Storage(base / 'jobs')
    assert store.dsn and store.bucket and store.client.meta.endpoint_url == os.environ['GAMECHECK_S3']
    assert not (store.base / 'jobs.sqlite').exists()
    project = 'Медоеды · тест'
    first, second = [(ROOT / 'qa/builds' / name).read_bytes() for name in ['03-missing.zip', '01-good.zip']]
    ticket = store.admit('a', project, [first, second])
    assert store.status(ticket, 'a') == dict(state='queued', summary=None)
    assert store.get(ticket + '/0.zip') == first and store.get(ticket + '/1.zip') == second
    with store.tx() as sql:
        spec = json.loads(sql('SELECT spec FROM gc_batches WHERE ticket=?', ticket).fetchone()[0])
    assert spec['hashes'] == [digest(first), digest(second)]
    try:
        store.status(ticket, 'b')
        raise AssertionError('owner isolation')
    except KeyError:
        pass
    store.admit('b', project, [second])
    try:
        store.admit('a', project, [first])
        raise AssertionError('duplicate')
    except ValueError:
        pass
    # Two sessions start concurrently with one remaining slot. Use distinct project names
    # so the test exercises the transaction lock, not just the unique index.
    ready = threading.Barrier(2, timeout=12)

    def submit(name):
        ready.wait()
        try:
            return store.admit('a', name, [second])
        except ValueError as exc:
            if 'Quota' not in str(exc):
                raise
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        admitted = list(pool.map(submit, ['one', 'two']))
    assert sum(map(bool, admitted)) == 1
    with store.tx() as sql:
        sql("UPDATE gc_batches SET state='running' WHERE ticket=?", ticket)
    assert store.status(ticket, 'a')['state'] == 'running'
    summary = dict(versions=2, project=project)
    store.put(ticket + '/report.json', json.dumps(summary).encode())
    with store.tx() as sql:
        sql("UPDATE gc_batches SET state='done', summary=? WHERE ticket=?", json.dumps(summary), ticket)
    reopened = Storage(store.base)
    assert reopened.status(ticket, 'a') == {'state': 'done', 'summary': summary}
    assert json.loads(reopened.get(ticket + '/report.json')) == summary
    reopened.admit('a', project, [second])
    assert 'gamecheck_batches{state="queued"} 3' in reopened.metrics()
    assert 'gamecheck_batches{state="done"} 1' in reopened.metrics()
    # Inject a failed upload before an object exists. The owner must regain the slot.
    with patch.object(store, 'put', side_effect=OSError('test upload failure')):
        try:
            store.admit('b', 'rollback', [first])
            raise AssertionError('Expected upload error')
        except OSError as exc:
            assert str(exc) == 'test upload failure'
    with store.tx() as sql:
        assert sql('SELECT COUNT(*) FROM gc_batches WHERE project=?', 'rollback').fetchone()[0] == 0
    store.admit('b', 'rollback', [first])
    # A SQL rollback and S3 writes are separate operations. Measure what remains
    # after the first upload succeeds but the second fails. Only Moto is affected.
    put = store.put
    written = []

    def fail_second(name, body):
        if written:
            raise OSError('second object failed')
        put(name, body)
        written.append(name)

    with patch.object(store, 'put', side_effect=fail_second):
        try:
            store.admit('c', 'partial', [first, second])
            raise AssertionError('Expected second upload failure')
        except OSError as exc:
            assert str(exc) == 'second object failed'
    with store.tx() as sql:
        assert sql('SELECT COUNT(*) FROM gc_batches WHERE project=?', 'partial').fetchone()[0] == 0
    leftovers = store.client.list_objects_v2(Bucket=store.bucket, Prefix=written[0].split('/')[0] + '/')
    orphan_count = leftovers['KeyCount']
    assert orphan_count == 0
    assert store.get(ticket + '/0.zip') == first and store.get(ticket + '/1.zip') == second
    # If cleanup itself fails, don't mask the failed upload. Simulate a lost
    # acknowledgement: the second object is stored, then PUT raises.
    written.clear()

    def lost_response(name, body):
        put(name, body)
        written.append(name)
        if len(written) == 2:
            raise OSError('upload response lost')

    with patch.object(store, 'put', side_effect=lost_response), \
            patch.object(store.client, 'delete_object', side_effect=OSError('cleanup unavailable')) as deletion:
        try:
            store.admit('c', 'cleanup-error', [first, second])
            raise AssertionError('Expected lost response')
        except OSError as exc:
            assert str(exc) == 'upload response lost'
        assert [c.kwargs['Key'] for c in deletion.call_args_list] == written
    with store.tx() as sql:
        assert sql('SELECT COUNT(*) FROM gc_batches WHERE project=?', 'cleanup-error').fetchone()[0] == 0
    # Test maintenance on the loopback emulator only.
    for name in written:
        store.client.delete_object(Bucket=store.bucket, Key=name)
    files = store.client.list_objects_v2(Bucket=store.bucket)['KeyCount']
    assert files == 7
    store.client.close()
    reopened.client.close()
    return dict(objects=files, mixedOwnerQuota=True, duplicateRejected=True, ownerIsolation=True,
                transactions=True, reopen=True, verifiedVersions=2, concurrentSlots=sum(map(bool, admitted)),
                orphanObjectsAfterPartialFailure=orphan_count, originalErrorPreserved=True)


def main():
    if not __debug__:
        raise RuntimeError('Assertions required')
    with tempfile.TemporaryDirectory(prefix='pg-', dir=CACHE) as temp:
        base = Path(temp)
        # Ignore application, PG, AWS and proxy settings from the user session.
        env = {k: v for k, v in os.environ.items()
               if not k.upper().startswith(('PG', 'AWS', 'BOTO', 'MOTO', 'GAMECHECK'))
               and not k.upper().endswith('_PROXY')}
        env.update(AWS_ACCESS_KEY_ID='testing', AWS_SECRET_ACCESS_KEY='testing', AWS_DEFAULT_REGION='us-east-1',
                   AWS_CONFIG_FILE=str(base/'aws.conf'), AWS_SHARED_CREDENTIALS_FILE=str(base/'fake.credentials'),
                   AWS_EC2_METADATA_DISABLED='true', AWS_IGNORE_CONFIGURED_ENDPOINT_URLS='true',
                   BOTO_CONFIG=str(base/'boto.conf'), NO_PROXY='127.0.0.1,localhost',
                   S3_IGNORE_SUBDOMAIN_BUCKETNAME='true', TEMP=temp, TMP=temp)
        with patch.dict(os.environ, env, clear=True), cluster(base) as pg, object_store() as moto:
            result = dict(postgresql=pg, s3='Moto ' + moto, **exercise(base))
    print(json.dumps(result, ensure_ascii=True))


if __name__ == '__main__':
    main()
