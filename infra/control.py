"""Private Temporal control plane. The public/demo UI keeps its own SQLite queue."""
import asyncio
import json
import os
import secrets
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import threading
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/'.cache/temporal'
sys.path.insert(0, str(CACHE/'packages'))
from temporalio import activity
from temporalio.client import Client
from temporalio.common import WorkflowIDReusePolicy
from temporalio.worker import Worker
from temporalio.service import RPCError
from temporalio.exceptions import WorkflowAlreadyStartedError
from workflows import GameBatch
from store import Storage, digest

QUEUE = 'gamecheck-builds-v1'


class Executor:
    def __init__(self, db, *, demo=False, fail_once=False):
        self.db, self.demo, self.fail_once = db, demo, fail_once

    @activity.defn(name='check_game')
    def check(self, ticket: str) -> dict:
        if UUID(ticket).hex != ticket:
            raise ValueError('Invalid ticket')
        with self.db.tx() as db:
            state, raw, summary, owner, project = db('SELECT state,spec,summary,owner_id,project FROM gc_batches WHERE ticket=?', ticket).fetchone()
            if state == 'done':
                return json.loads(summary)
            if state not in ['queued','running']:
                raise ValueError('Ticket unavailable')
            prior = db("SELECT ticket,spec FROM gc_batches WHERE owner_id=? AND project=? AND state='done' ORDER BY created DESC LIMIT 20", owner,project).fetchall()
            db("UPDATE gc_batches SET state='running' WHERE ticket=?", ticket)
        spec = json.loads(raw)
        attempt = activity.info().attempt
        if self.fail_once and attempt == 1:
            raise RuntimeError('Simulated transient error before execution')
        if spec['profile'] != 'local' and not self.demo:
            raise ValueError('Test profile not allowed')
        with tempfile.TemporaryDirectory(dir=self.db.base) as tmp:
            folder = Path(tmp)
            history = []
            for key, previous in reversed(prior):
                past = json.loads(previous)
                if (past['scope'],past['profile']) == (spec['scope'],spec['profile']):
                    history.extend((key,index,run_id) for index,run_id in enumerate(past['ids']))
            spec['history'] = []
            for key,index,run_id in history[-20:]:
                if UUID(run_id).hex != run_id.replace('-',''):
                    raise ValueError('Invalid previous run ID')
                (folder/(run_id+'.json')).write_bytes(self.db.get(f'{key}/{index}.json'))
                spec['history'].append(run_id)
            (folder/'plan.json').write_text(json.dumps(spec),encoding='utf8')
            for i, expected in enumerate(spec['hashes']):
                data = self.db.get(f'{ticket}/{i}.zip')
                if digest(data) != expected:
                    raise ValueError('Checksum mismatch')
                (folder/f'{i}.zip').write_bytes(data)
            if os.getenv('GAMECHECK_ISOLATION','docker') == 'docker':
                profile = CACHE / 'seccomp.json'
                if digest(profile.read_bytes()) != 'cc3e61cabda6bbc1e53e54d27ba4d55a9d3be829b6dd1a596f4a7b31b1cc7849':
                    raise ValueError('Unexpected browser profile')
                if os.name != 'nt':
                    folder.chmod(0o700)
                cmd = ['docker','run','--rm','--init','--network=none','--read-only',
                       '--user',str(os.getuid())+':'+str(os.getgid()) if os.name!='nt' else 'node',
                       '--security-opt','seccomp='+str(profile),'--mount',
                       'type=bind,src='+str(ROOT/'.cache/clamav/database')+',dst=/var/lib/clamav,readonly',
                       '--cap-drop=ALL','--security-opt=no-new-privileges','--pids-limit=180',
                       '--memory=3g','--cpus=2','--tmpfs','/tmp:rw,nosuid,size=512m',
                       '--shm-size=256m','--mount', 'type=bind,src='+tmp+',dst=/work',
                       'gamecheck-worker:local','/work']
            elif self.demo or os.getenv('GAMECHECK_ISOLATION') == 'trusted-local':
                cmd = ['node','infra/runner.mjs',tmp]
            else:
                raise ValueError('Invalid isolation mode')
            env = {k:v for k,v in os.environ.items() if k.upper() in (
                'PATH','SYSTEMROOT','TEMP','TMP','TMPDIR','LOCALAPPDATA','HOMEPATH','HOMEDRIVE','PATHEXT',
                'HOME','USERPROFILE','LANG','PLAYWRIGHT_BROWSERS_PATH','CLAMSCAN_PATH','DOCKER_HOST','DOCKER_CONFIG')}
            subprocess.run(cmd, cwd=ROOT, timeout=570, check=True, env=env)
            results = []
            for i, run in enumerate(spec['ids']):
                path = folder/f'{i}.json'
                if path.is_symlink() or path.stat().st_size > 20*1024**2:
                    raise ValueError('Invalid worker output')
                content = path.read_bytes()
                report = json.loads(content)
                if report['runId'] != run or report['sha256'] != spec['hashes'][i]:
                    raise ValueError('Unmatched report')
                self.db.put(f'{ticket}/{i}.json', content)
                results.append(dict(active=report['active'], ms=report['durationMs'], rules=len(report['ruleResults']),
                                    scan=report['scan']['status']))
        out = dict(versions=results, attempt=attempt)
        with self.db.tx() as db:
            db("UPDATE gc_batches SET state='done',summary=? WHERE ticket=?", json.dumps(out),ticket)
        return out


async def orchestrate(client, db, ticket):
    try:
        try:
            handle = await client.start_workflow(GameBatch.run, ticket, id='gc-'+ticket, task_queue=QUEUE,
                                                 execution_timeout=timedelta(minutes=27),id_reuse_policy=WorkflowIDReusePolicy.REJECT_DUPLICATE)
        except WorkflowAlreadyStartedError:  # reconnect after service restart
            handle = client.get_workflow_handle('gc-'+ticket)
        await handle.result()
    except RPCError:
        # A transient control-plane outage must not mark an accepted job as failed.
        return
    except Exception:
        with db.tx() as tx:
            tx("UPDATE gc_batches SET state='failed' WHERE ticket=? AND state<>'done'",ticket)
        raise


async def recover(client, db):
    running = {}
    while True:
        with db.tx() as tx:
            jobs = tx("SELECT ticket FROM gc_batches WHERE state IN ('queued','running') ORDER BY created").fetchall()
        for (key,) in jobs:
            if key not in running:
                running[key] = asyncio.create_task(orchestrate(client, db, key))
        for key, task in list(running.items()):
            if task.done():
                if task.exception():
                    print('workflow error',key,flush=True)
                del running[key]
        await asyncio.sleep(2)


def api(db, keys):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, status, body, content_type='application/json'):
            raw = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(raw)))
            self.send_header('Cache-Control','no-store')
            self.end_headers()
            self.wfile.write(raw)

        def dispatch(self):
            try:
                self.connection.settimeout(20)
                token = self.headers.get('Authorization','')
                owner = next((a for a,k in keys.items() if secrets.compare_digest(token.encode(),('Bearer '+k).encode())),None)
                if not owner:
                    return self.reply(401,{})
                if self.command == 'POST' and self.path == '/runs':
                    size = int(self.headers.get('Content-Length','0'))
                    if size < 1 or size > 105_000_000:
                        return self.reply(413,{})
                    data = self.rfile.read(size)
                    if len(data) != size:
                        return self.reply(400,{})
                    ticket = db.admit(owner,self.headers.get('X-Project','default'),[data],self.headers.get('X-Scope','menu'))
                    return self.reply(202,{'ticket':ticket})
                if self.command == 'GET' and self.path == '/metrics':
                    return self.reply(200,db.metrics().encode(),'text/plain; version=0.0.4')
                parts = self.path.strip('/').split('/')
                if self.command == 'GET' and len(parts) in (2,3) and parts[0]=='runs':
                    key = parts[1]
                    status = db.status(key,owner)
                    if len(parts)==2:
                        return self.reply(200,status)
                    if status['state']=='done' and parts[2]=='report':
                        return self.reply(200,db.get(key+'/0.json'))
                self.reply(404,{})
            except KeyError:
                self.reply(404,{})
            except ValueError:
                self.reply(409,{'error':'Invalid build or quota exceeded'})
            except Exception:
                self.reply(503,{'error':'Storage unavailable'})
        do_GET = do_POST = dispatch
    return Handler


async def main():
    db = Storage(ROOT/'infra/.local')
    client = await Client.connect(os.getenv('TEMPORAL_ADDRESS','127.0.0.1:7233'))
    if sys.argv[1]=='worker':
        count = max(1,min(int(os.getenv('GAMECHECK_SLOTS','1')),4))
        with ThreadPoolExecutor(max_workers=count) as pool:
            await Worker(client, task_queue=QUEUE, workflows=[GameBatch], activities=[Executor(db).check],
                         max_concurrent_activities=count, activity_executor=pool).run()
    elif sys.argv[1]=='api':
        keys = json.loads(os.environ['GAMECHECK_KEYS'])
        if not keys or any(not isinstance(k,str) or len(k)<24 for k in keys.values()) or len(set(keys.values()))!=len(keys):
            raise ValueError('Distinct bearer keys required (24+ characters)')
        server = ThreadingHTTPServer(('127.0.0.1',4180), api(db,keys))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            await recover(client,db)
        finally:
            server.shutdown()
    else:
        raise ValueError('api | worker')

if __name__ == '__main__':
    asyncio.run(main())
