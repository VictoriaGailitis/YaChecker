"""Offline CPU pilot. No connection to GameCheck or uploaded ZIPs."""
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time
from urllib.request import ProxyHandler, build_opener

HERE = Path(__file__).resolve().parent
CACHE = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(CACHE/'packages'))
import psutil

REVISION = '03bbed48a65b0df9afcba4e767935ca888fa46e3'
MODEL = CACHE/'T-Decision-1-0.8B-Q4_K_M.gguf'
SERVER = CACHE/'bin/llama-server.exe'
MODE = sys.argv[2] if len(sys.argv)>2 else 'text'
if MODE not in ('text','vision','ocr'):
    sys.exit('Expected text, vision or ocr')
ADAPTER = CACHE/'src/tdecision_adapter.py'
LOGS = HERE.parents[1]/'.test-data'
LOGS.mkdir(exist_ok=True)
ENV = {**os.environ, 'HF_HUB_OFFLINE':'1', 'PYTHONUTF8':'1', 'NO_PROXY':'127.0.0.1,localhost',
       'PYTHONPATH':str(CACHE/'packages'), 'PYTHONDONTWRITEBYTECODE':'1', 'HF_HOME':str(CACHE/'hf')}
http = build_opener(ProxyHandler({}))
children = []
finished = threading.Event()
samples = []


def sample():
    while not finished.is_set():
        rss = 0
        for proc in list(children):
            try:
                rss += psutil.Process(proc.pid).memory_info().rss
            except psutil.Error:
                pass
        samples.append(rss)
        finished.wait(.1)


def start(args, name, endpoint):
    with (LOGS/(name+'.log')).open('wb') as log:
        p = subprocess.Popen([str(x) for x in args], env=ENV, cwd=CACHE,
                             stdout=log, stderr=subprocess.STDOUT,
                             creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    children.append(p)
    limit = time.monotonic()+110
    while time.monotonic()<limit and p.poll() is None:
        try:
            if endpoint:
                with http.open(endpoint,timeout=1) as r:
                    if r.status == 200:
                        return
            else:
                with socket.create_connection(('127.0.0.1',port),timeout=1):
                    return
        except OSError:
            time.sleep(.2)
    raise RuntimeError('Startup failed. See .test-data/'+name+'.log')


def check(path, digest):
    with path.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=digest:
            raise RuntimeError('Hash mismatch for '+path.name)


check(MODEL,'728c15b52446c314fa93dd1af28d94ad6aefd163499afaf0749be8d7111f0e49')
check(ADAPTER,'012114fc738decb68edfb3ec072d3a7691c74ec41108c75e5306982dfa65328e')
check(SERVER,'550055b196f4f0f6129f4c5b8fd8afef42aaae3ee37dd4da536266085bc4e8a4')
extra=[]
if MODE=='vision':
    projector=CACHE/'mmproj-BF16.gguf'
    check(projector,'27dfa158ee0c5405c1458d6a951f8aca994e08a4c975a09f350a4fc64e198284')
    extra=['--mmproj',projector,'--no-mmproj-offload']
    # Only prompt formatting runs in Python. llama.cpp decodes the PNG itself.
    source=ADAPTER.read_text(encoding='utf-8')
    original='self.processor = AutoProcessor.from_pretrained(source, revision=revision)'
    if source.count(original)!=1:
        raise RuntimeError('Unknown adapter revision')
    ADAPTER=LOGS/'decision-image-template.py'
    ADAPTER.write_text(source.replace(original,'self.processor = self.tokenizer'),encoding='utf-8')
with socket.socket() as a, socket.socket() as b:
    a.bind(('127.0.0.1',0))
    b.bind(('127.0.0.1',0))
    backend,port=a.getsockname()[1],b.getsockname()[1]
url='http://127.0.0.1:'+str(backend)
ENV['GAMECHECK_DECISION_PORT']=str(port)
start_at=time.monotonic()
monitor=threading.Thread(target=sample,daemon=True)
monitor.start()
try:
    start([SERVER,'--model',MODEL,'--alias','T-Decision-1','--host','127.0.0.1','--port',backend,
           '--ctx-size',1024,'--batch-size',1024,'--ubatch-size',1024,'--parallel',1,'--threads',4,
           '--threads-batch',4,'--no-cache-prompt','--no-context-shift','--n-gpu-layers',0,
           '--flash-attn','on',*extra], 'decision-llama',url+'/health')
    start([sys.executable,ADAPTER,'--backend','llama','--url',url,'--model-path',CACHE/'tokenizer',
           '--port',port,'--host','127.0.0.1','--concurrency',1],'decision-adapter',None)
    load_ms=round((time.monotonic()-start_at)*1000)
    result={'mode':MODE,'model':MODEL.name,'revision':REVISION,'llama':'b12701','threads':4,'gpuLayers':0,
            'context':1024,'startupMs':load_ms,'logicalCPUs':psutil.cpu_count(),
            'memoryMiB':round(psutil.virtual_memory().total/2**20)}
    for split in ('dev','eval'):
        args=['node',str(HERE/'compare.mjs'),'--ai']+(['--eval'] if split=='eval' else [])
        if MODE!='text':
            args.append('--'+MODE)
        proc=subprocess.run(args,env=ENV,stdout=subprocess.PIPE,encoding='utf-8',timeout=330)
        data=json.loads(proc.stdout)
        if proc.returncode or data['aiStatus']!='completed':
            raise RuntimeError([r.get('error') for r in data['rows'] if 'error' in r])
        if any(r['model']!='T-Decision-1' for r in data['rows']):
            raise RuntimeError('Unexpected model')
        result[split]=data
        print(split,data['ai'],data['timing'],data['utility'],flush=True)
    result['serverPeakRssMiB']=round(max(samples)/2**20,1)
    result['elapsedMs']=round((time.monotonic()-start_at)*1000)
    print(result['serverPeakRssMiB'],'MiB',result['elapsedMs'],'ms')
    (HERE/('result.json' if MODE=='text' else MODE+'.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
finally:
    finished.set()
    monitor.join()
    for p in reversed(children):
        if p.poll() is None:
            p.terminate()
            try:
                p.wait(8)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
