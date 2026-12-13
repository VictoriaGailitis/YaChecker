import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {cpus,release,arch,totalmem} from 'node:os';
import assert from 'node:assert/strict';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const report=JSON.parse(execFileSync(process.execPath,['qa/score.mjs','reports/core'],{encoding:'utf8'}));
const tests=read('qa/expected.json').tests;
const records=Object.keys(tests).map(name=>read('reports/core/'+name+'.json'));
const times=records.map(r=>r.durationMs).sort((a,b)=>a-b);
const groups=records[0].checks.map(({group},i)=>{
  const values=records.map(r=>r.checks[i].status);
  return {group:group??['zip','resources','js','sdk'][i],...Object.fromEntries(['passed','problem','inconclusive'].map(k=>[k,values.filter(v=>v===k).length]))};
});
const windows=[...new Set(records.map(r=>r.runtime.windowMs).filter(Boolean))];
assert.deepEqual(windows,[5000],'Run the core suite with the default 5000 ms observation window');
const result={...report,groups,p50Ms:times[Math.ceil(times.length*.5)-1],p95Ms:times[Math.ceil(times.length*.95)-1],
  environment:{os:process.platform,release:release(),arch:arch(),model:cpus()[0].model.trim(),logicalCPUs:cpus().length,visibleMemoryBytes:totalmem(),node:process.version,chromium:records[0].runtime.browser},
  observationMs:windows[0],profile:records[0].profile,scope:records[0].scope};
if(process.argv.includes('--check')){
  const saved=read('reports/core/summary.json');
  assert.deepEqual({...result,environment:saved.environment},saved);
}else writeFileSync('reports/core/summary.json',JSON.stringify(result,null,2)+'\n');
console.log(result);
