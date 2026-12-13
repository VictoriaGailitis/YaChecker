"""Run API suites sequentially. Only the test process tree is sampled."""
import hashlib
import json
import platform
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '.cache/metrics'))
import psutil

SUITES = {
    'base': 'accept.ts', 'audit': 'audit.ts', 'graphics': 'graphics.ts',
    'av': 'isolated-av.mjs', 'explore': 'explore.ts', 'behavior': 'behavior.ts', 'paths': 'paths.ts',
    'publication': 'addons.mjs', 'puzzle': 'puzzle.mjs'
}
REPORTS = ROOT / 'reports'
OUT = REPORTS / 'acceptance'
LOGS = ROOT / '.test-data'
INTERVAL = 0.2


def measure(key):
    start = time.monotonic()
    iso = datetime.now(timezone.utc).isoformat()
    folder = REPORTS / key if key in ('publication', 'puzzle') else REPORTS
    before = {p: p.stat().st_mtime_ns for p in folder.glob('*.json')}
    peak = samples = processes = 0
    cpu = {}
    with (LOGS / ('bench-' + key + '.log')).open('wb') as log:
        with subprocess.Popen(['node', 'tests/' + SUITES[key]], cwd=ROOT,
                              stdout=log, stderr=subprocess.STDOUT) as proc:
            parent = psutil.Process(proc.pid)
            while proc.poll() is None:
                try:
                    tree = [parent] + parent.children(recursive=True)
                except psutil.Error:
                    tree = [parent]
                rss = 0
                for child in tree:
                    try:
                        with child.oneshot():
                            t = child.cpu_times()
                            cpu[(child.pid, child.create_time())] = t.user + t.system
                            rss += child.memory_info().rss
                    except psutil.Error:
                        continue
                peak = max(peak, rss)
                processes = max(processes, len(tree))
                samples += 1
                try:
                    proc.wait(timeout=INTERVAL)
                except subprocess.TimeoutExpired:
                    pass
    elapsed = time.monotonic() - start
    files = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(folder.glob('*.json'))
             if p.name != 'summary.json' and p.stat().st_mtime_ns != before.get(p)}
    return dict(key=key, startedAt=iso, elapsedMs=round(elapsed * 1000), exitCode=proc.returncode,
                samples=samples, peakProcesses=processes, peakRssMiB=round(peak / 2**20, 1),
                cpuSeconds=round(sum(cpu.values()), 2), meanCores=round(sum(cpu.values())/elapsed, 2),
                platform=platform.system(), logicalCPUs=psutil.cpu_count(),
                ramMiB=round(psutil.virtual_memory().total / 2**20), psutil=psutil.__version__,
                node=subprocess.check_output(['node', '-v'], text=True).strip(),
                intervalMs=round(INTERVAL * 1000), reports=files)


if __name__ == '__main__':
    keys = sys.argv[1:] or list(SUITES)
    if not set(keys).issubset(SUITES):
        sys.exit('Choose from ' + ', '.join(SUITES))
    OUT.mkdir(parents=True, exist_ok=True)
    LOGS.mkdir(exist_ok=True)
    failed = False
    for key in keys:
        print('Running', key, flush=True)
        out = OUT / (key + '.json')
        out.write_text(json.dumps({'key': key, 'exitCode': None}))
        result = measure(key)
        out.write_text(json.dumps(result, indent=2) + '\n')
        print(key, result['exitCode'], result['elapsedMs'], result['peakRssMiB'], 'MiB',
              len(result['reports']), 'reports', flush=True)
        if result['exitCode'] != 0:
            print('See .test-data/bench-' + key + '.log', flush=True)
            failed = True
    sys.exit(int(failed))
