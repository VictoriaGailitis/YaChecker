"""Ephemeral, local only. Run with Python 3.12 after infra/setup.ps1."""
from control import (ROOT, CACHE, Storage, Executor, Client, Worker, GameBatch, QUEUE,
                     orchestrate, api, ThreadingHTTPServer, ThreadPoolExecutor)
import os
import http.client
import time
import asyncio
import json
import threading
import socket
import subprocess
import tempfile
import secrets
from pathlib import Path


async def test():
    for name in ['GAMECHECK_BUCKET','GAMECHECK_DSN']:
        os.environ.pop(name,None)
    os.environ['GAMECHECK_ISOLATION']='trusted-local'
    with tempfile.TemporaryDirectory(dir=ROOT/'.test-data') as directory:
        base = Path(directory)
        store = Storage(base)
        game = lambda name:(ROOT/'qa/builds'/(name+'.zip')).read_bytes()
        key, second = secrets.token_hex(24), secrets.token_hex(24)
        server = ThreadingHTTPServer(('127.0.0.1',0),api(store,{'owner':key,'other':second}))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        def request(path='/runs', token=key, post=False):
            c = http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=5)
            c.request('POST' if post else 'GET',path,game('02-no-index') if post else None,
                      headers={'Authorization':'Bearer '+token})
            result = c.getresponse()
            content = result.read()
            c.close()
            return result.status,content
        try:
            assert request(token='wrong',post=True)[0] == 401
            code, body = request(post=True)
            assert code == 202
            ticket = json.loads(body)['ticket']
            assert request(post=True)[0] == 409
            assert request('/runs/'+ticket,second)[0] == 404
            multi = store.admit('owner','history',[game('03-missing'),game('01-good')],fixture=True)
            try:
                store.admit('owner','limit',[game('01-good')])
                raise AssertionError('Owner quota')
            except ValueError:
                pass
            with socket.socket() as s:
                s.bind(('127.0.0.1',0))
                port = s.getsockname()[1]
            exe = CACHE/'temporal.exe'
            args = [str(exe) if exe.exists() else 'temporal','server','start-dev','--headless',
                    '--ip','127.0.0.1','--port',str(port),'--db-filename',str(base/'temp.db'),
                    '--log-level','error']
            proc = subprocess.Popen(args,stdout=subprocess.DEVNULL)
            started = time.monotonic()
            try:
                for _ in range(70):
                    if proc.poll() is not None:
                        raise RuntimeError('CLI failed')
                    try:
                        client = await Client.connect('127.0.0.1:'+str(port))
                        break
                    except RuntimeError:
                        await asyncio.sleep(.3)
                else:
                    raise TimeoutError('Temporal startup')
                with ThreadPoolExecutor(max_workers=2) as pool:
                    async with Worker(client,task_queue=QUEUE,workflows=[GameBatch],
                                     max_concurrent_activities=2,activity_executor=pool,
                                     activities=[Executor(store,demo=True,fail_once=True).check]):
                        await asyncio.gather(*(orchestrate(client, store, t) for t in [ticket,multi]))
                        # A second dispatcher recovering the same ID must reconnect to the completed workflow.
                        await orchestrate(client, store, multi)
                        result = store.status(multi,'owner')['summary']
                        assert result['attempt']==2
                        assert [v['active'] for v in result['versions']]==[1,0]
                        reports = [json.loads(store.get(multi+'/'+str(i)+'.json')) for i in [0,1]]
                        assert reports[1]['previousRunId']==reports[0]['runId']
                        assert request('/runs/'+ticket+'/report')[0]==200
                        assert request('/runs/'+ticket+'/report',second)[0]==404
                        assert b'state="done"} 2' in request('/metrics')[1]
                        # Separate POSTs for one owner/project keep the same report history.
                        code, data = request(post=True)
                        assert code == 202
                        latest = json.loads(data)['ticket']
                        await orchestrate(client,store,latest)
                        a,b = [json.loads(store.get(t+'/0.json')) for t in [ticket,latest]]
                        assert b['previousRunId']==a['runId']
                        evidence = dict(crossRequestHistory=True,backend='Temporal CLI dev + SQLite/files',slots=2,workflows=3,
                          forcedFailures=3,historyLinked=True,versionSeries=result,
                          noIndex=store.status(ticket,'owner')['summary'],
                          ownerIsolation=True,quota=True,metrics=True,elapsedMs=round(1000*(time.monotonic()-started)))
                        print(evidence)
                        (ROOT/'infra/measurement.json').write_text(json.dumps(evidence,indent=2)+'\n')
            finally:
                proc.terminate()
                proc.wait(timeout=10)
        finally:
            server.shutdown()
            server.server_close()

if __name__=='__main__':
    (ROOT/'.test-data').mkdir(exist_ok=True)
    asyncio.run(test())
