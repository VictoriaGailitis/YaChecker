import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {registry} from '../src/registry.ts';
import {validatePathSeries} from './path-expectations.ts';
import {rowFor,total,verifyRun,sha} from './acceptance-lib.mjs';
import {render} from './acceptance-html.mjs';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const spec=read('qa/acceptance.json');
const dir='reports/acceptance/';
const baseline=read('reports/summary.json');
assert.ok(baseline.complete&&!baseline.errors.length);
const suites=[],runs=new Map(),cases=new Map();
const labels={base:'Основная серия и мутации',audit:'Код и вёрстка',graphics:'Canvas и WebGL',av:'ClamAV',
  explore:'Поиск кнопок и OCR',behavior:'Поведение и код',paths:'Повтор маршрутов'};
for(const [key,expected] of Object.entries(spec)){
  const raw=new Map(Object.keys(expected).map(name=>[name,readFileSync('reports/'+name+'.json')]));
  const measurement=read(dir+key+'.json');
  verifyRun(key,expected,measurement,raw);
  const rows=[];
  for(const [name,bytes] of raw){
    const r=JSON.parse(bytes);
    assert.ok(!runs.has(r.runId)&&!cases.has(name),name+' duplicate');
    runs.set(r.runId,r);
    cases.set(name,r);
    rows.push(rowFor(name,expected[name],r));
  }
  const {reports,...metrics}=measurement;
  suites.push({key,label:labels[key],metrics,totals:total(rows),rows});
}
assert.deepEqual(readdirSync('reports').filter(n=>n.endsWith('.json')&&n!=='summary.json').sort(),
  [...cases.keys()].map(n=>n+'.json').sort());
for(const r of runs.values()){
  if(r.previousRunId){
    const prev=runs.get(r.previousRunId);
    assert.ok(prev&&prev.projectId===r.projectId&&prev.startedAt<=r.startedAt,r.fileName+' missing predecessor');
  }
}
validatePathSeries(new Map(Object.keys(spec.paths).map(n=>[n.slice(6),cases.get(n)])));
const hashes=new Set([...runs.values()].map(r=>r.sha256));
const fixtures=readdirSync('qa/builds').filter(n=>n.endsWith('.zip'));
const boundaries=fixtures.filter(n=>!hashes.has(sha(readFileSync('qa/builds/'+n))));
assert.deepEqual(boundaries.sort(),['bytes-100000000.zip','bytes-100000001.zip']);
const rows=suites.flatMap(s=>s.rows);
const totals=total(rows);
const rules=Object.values(registry).filter(c=>[...runs.values()].some(r=>r.ruleResults.some(x=>x.checkId===c.id))).map(({id,title,review})=>{
  const results=[...runs.values()].map(r=>r.ruleResults.find(c=>c.checkId===id)).filter(Boolean);
  const count=state=>results.filter(c=>c.executionState===state).length;
  return {id,title,review,completed:count('completed'),skipped:count('skipped'),timed_out:count('timed_out'),
    interrupted:count('interrupted'),withFindings:results.filter(c=>c.findings>0).length};
});
const result={version:1,ok:!totals.FP&&!totals.FN,baseline,totals,
  fixtures:fixtures.length,representedByHash:fixtures.length-boundaries.length,boundaries,
  suiteMs:suites.reduce((a,s)=>a+s.metrics.elapsedMs,0),peakRssMiB:Math.max(...suites.map(s=>s.metrics.peakRssMiB)),
  rules,suites};
writeFileSync(dir+'summary.json',JSON.stringify(result,null,2)+'\n');
writeFileSync(dir+'index.html',render(result));
console.log('Acceptance',totals, result.suiteMs+' ms',result.peakRssMiB+' MiB');
if(!result.ok)process.exitCode=1;
