// Evaluate the exact fixture versions that were run. The fourth build is a repeat, not another six cases.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
const kinds=['storage','webgl','login','ads','audio','redirect'];
const model='T-Decision 1 · 0.8B Q4_K_M';
const runs=[],cases=[],times=[];
for(const [build,expected] of Object.entries({broken:'risk',fixed:'safe',unclear:'unclear',returned:null})){
  const name='context-'+build;
  const r=JSON.parse(await readFile('reports/publication/'+name+'.json','utf8'));
  const zip=await readFile('qa/publication/builds/'+name+'.zip');
  assert.equal(r.sha256,createHash('sha256').update(zip).digest('hex'),name+' · обновите отчёты командой pnpm test:context');
  const {context:c}=r;
  assert.equal(c.model,model);
  assert.equal(c.reason,undefined);
  assert.deepEqual(c.rows.map(t=>t.kind).sort(),[...kinds].sort());
  assert.ok(r.changes.filter(t=>t.issue.group==='context').every(t=>t.issue.review));
  const rows=c.rows.map(row=>{
    assert.ok(['safe','risk','unclear'].includes(row.choice)&&Number.isFinite(row.ms));
    times.push(row.ms);
    const reset=row.kind==='storage'&&row.observation==='reset';
    if(reset&&row.choice!=='risk')assert.equal(r.ruleResults.find(t=>t.checkId==='context.storage').status,'inconclusive');
    // Counterfactual scoring only. Production displays the disagreement instead of rewriting a model answer.
    const item={build,kind:row.kind,location:row.location,expected,allCalls:'risk',ai:row.choice,
      observation:row.observation,withReset:reset?'risk':row.choice,ms:row.ms};
    if(expected)cases.push(item);
    return item;
  });
  runs.push({build,sha256:r.sha256,aiMs:c.durationMs,totalMs:r.durationMs,rows});
}
function score(method){
  const count=(label,pred)=>cases.filter(c=>c.expected===label&&pred(c[method])).length;
  return {exact:cases.filter(c=>c.expected===c[method]).length,total:cases.length,
    riskFound:count('risk',v=>v==='risk'),riskMissed:count('risk',v=>v!=='risk'),
    falseAlertsOnSafe:count('safe',v=>v==='risk'),alertsOnUnclear:count('unclear',v=>v==='risk'),
    correctlyAbstained:count('unclear',v=>v==='unclear'),abstained:cases.filter(c=>c[method]==='unclear').length};
}
const scores={allCalls:score('allCalls'),ai:score('ai'),withReset:score('withReset')};
const repeated=runs[3].rows.filter(row=>runs[0].rows.some(a=>a.kind===row.kind&&a.ai===row.ai)).length;
times.sort((a,b)=>a-b);
const quantile=q=>times[Math.ceil(times.length*q)-1];
const time={n:times.length,p50Ms:quantile(.5),p95Ms:quantile(.95),aiMs:runs.reduce((s,r)=>s+r.aiMs,0),totalMs:runs.reduce((s,r)=>s+r.totalMs,0)};
const result={model,scope:'Синтетические примеры автора, 6 на класс. Только storage исполняется в Chromium. Повтор исключён из оценки, включён во время.',
  methods:{allCalls:'Отмечать любой отобранный вызов. Это условная база сравнения, не метрики правил GameCheck.',
    ai:'Ответ T-Decision по контексту JS.',withReset:'Отдельный расчёт с приоритетом наблюдаемого сброса. В интерфейсе конфликт показывается отдельно.'},
  scores,repeated,outOf:kinds.length,time,runs};
await writeFile(new URL('./result.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.table(scores);
console.log({repeated,time});
