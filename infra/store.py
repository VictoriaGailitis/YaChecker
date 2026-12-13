"""Local SQLite/files for the demo, PostgreSQL and S3 for shared workers."""
import hashlib
import json
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

digest = lambda b: hashlib.sha256(b).hexdigest()


class Storage:
    def __init__(self, base: Path):
        self.base = base
        self.base.mkdir(exist_ok=True, parents=True)
        self.dsn = os.getenv('GAMECHECK_DSN')
        self.bucket = os.getenv('GAMECHECK_BUCKET')
        if bool(self.dsn) != bool(self.bucket):
            raise ValueError('Set both GAMECHECK_DSN and GAMECHECK_BUCKET, or neither')
        if self.bucket:
            import boto3
            self.client = boto3.client('s3', endpoint_url=os.environ['GAMECHECK_S3'])
            self.client.head_bucket(Bucket=self.bucket)
        with self.tx() as db:
            db("""CREATE TABLE IF NOT EXISTS gc_batches (
                ticket TEXT PRIMARY KEY, owner_id TEXT NOT NULL, project TEXT NOT NULL,
                created BIGINT NOT NULL, state TEXT NOT NULL, spec TEXT NOT NULL, summary TEXT)""")
            db("""CREATE UNIQUE INDEX IF NOT EXISTS gc_lock ON gc_batches(owner_id,project)
                   WHERE state IN ('queued','running')""")

    @contextmanager
    def tx(self):
        if self.dsn:
            import psycopg
            conn = psycopg.connect(self.dsn)
        else:
            conn = sqlite3.connect(self.base/'jobs.sqlite', timeout=12)
            conn.execute('BEGIN IMMEDIATE')
        try:
            def sql(query, *args):
                return conn.execute(query.replace('?', '%s') if self.dsn else query, args)
            yield sql
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def put(self, name, data):
        if self.bucket:
            self.client.put_object(Bucket=self.bucket, Key=name, Body=data)
        else:
            path = self.base / name
            path.parent.mkdir(exist_ok=True, parents=True)
            tmp = path.with_suffix('.tmp')
            tmp.write_bytes(data)
            tmp.replace(path)

    def get(self, name):
        if self.bucket:
            return self.client.get_object(Bucket=self.bucket, Key=name)['Body'].read()
        return (self.base / name).read_bytes()

    def admit(self, owner, project, versions, scope='menu', fixture=False):
        if not 1 <= len(versions) <= 5 or not project.strip() or len(project) > 80:
            raise ValueError('Invalid project or number of versions')
        if scope not in ('menu', 'paths', 'behavior', 'explore', 'start'):
            raise ValueError('Invalid scope')
        if any(len(b) > 105_000_000 or not b.startswith(b'PK') for b in versions) or sum(map(len, versions)) > 135_000_000:
            raise ValueError('ZIP limit')
        ticket = uuid4().hex
        spec = dict(project=project, scope=scope, profile='fixture-adapter' if fixture else 'local',
                    ids=[str(uuid4()) for _ in versions], hashes=[digest(b) for b in versions])
        with self.tx() as db:
            if self.dsn:
                db('SELECT pg_advisory_xact_lock(hashtext(?))', owner)
            jobs = db("SELECT project FROM gc_batches WHERE owner_id=? AND state IN ('queued','running')", owner).fetchall()
            if len(jobs) >= 2 or (project,) in jobs:
                raise ValueError('Quota or project busy')
            db('INSERT INTO gc_batches VALUES (?,?,?,?,?,?,NULL)', ticket, owner, project, int(time.time()), 'queued', json.dumps(spec))
            try:
                for i, data in enumerate(versions):
                    self.put(f'{ticket}/{i}.zip', data)
            except Exception:
                # A timed-out PUT may have reached storage. Compensate only the
                # attempted keys of this newly inserted ticket, never a prefix.
                for index in range(i + 1):
                    name = f'{ticket}/{index}.zip'
                    try:
                        if self.bucket:
                            self.client.delete_object(Bucket=self.bucket, Key=name)
                        else:
                            path = self.base / name
                            path.unlink(missing_ok=True)
                            path.with_suffix('.tmp').unlink(missing_ok=True)
                    except Exception:
                        pass  # Preserve the upload error even if compensation fails.
                raise
        return ticket

    def status(self, ticket, owner):
        with self.tx() as db:
            row = db('SELECT state,summary FROM gc_batches WHERE ticket=? AND owner_id=?', ticket, owner).fetchone()
            if not row:
                raise KeyError('Unknown ticket')
            return {'state':row[0], 'summary':json.loads(row[1] or 'null')}

    def metrics(self):
        with self.tx() as db:
            rows = dict(db('SELECT state,COUNT(*) FROM gc_batches GROUP BY state').fetchall())
        return '# TYPE gamecheck_batches gauge\n'+''.join(
            'gamecheck_batches{state="'+state+'"} '+str(rows.get(state,0))+'\n'
            for state in ['queued','running','done','failed'])
