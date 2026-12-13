import {cases,probe} from './cases.mjs';
import {emptyStudy} from '../../src/deep.ts';
import {graph} from '../../src/deep-code.ts';
import {collectCode,inspect} from '../../src/static.ts';
import {question,ContextCollector} from '../../src/context.ts';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export const artifact=new URL('./answers.json',import.meta.url);
export const model='T-Decision 1 · 0.8B Q4_K_M';
export function prepare(){
  const rows=cases.map(item=>{
    const {id,kind,expected}=item;
    const source='const run = '+item.fn.toString()+';\nrun(env);';
    const c=new ContextCollector(),study=emptyStudy(),g=graph(study.code);
    const file='snippet.js';
    assert.deepEqual(collectCode(file,source,()=>{},g,c),[]);
    assert.equal(new Set(c.items.map(r=>r.location)).size,1,id);
    assert.equal(c.items[0].kind,kind,id);
    g.finish();
    const hints=[...study.code.hints.map(h=>h.kind),...inspect(file,source).issues.map(i=>i.checkId)];
    const signal=hints.some(h=>['reset','context','js.external_auth','js.storage_reset','code.external_link'].includes(h));
    return {id,kind,expected,input:question(c.items[0]),hints,static:signal?'risk':'unclear',observation:probe(item)};
  });
  const hash=createHash('sha256').update(JSON.stringify(rows.map(({id,input})=>({id,input})))).digest('hex');
  return {hash,rows};
}
export function score({rows,hash},data){
  assert.equal(data.hash,hash,'Состав примеров или вопросов изменился. Повторите run.mjs.');
  assert.equal(data.model,model);
  const answers=data.batches.flatMap(b=>b.answers);
  assert.equal(answers.length,rows.length);
  const result=rows.map(({input,...item},i)=>{
    const {choice:ai,id}=answers[i];
    assert.equal(id,item.id);
    assert.ok(['risk','safe','unclear'].includes(ai));
    const combined=ai==='unclear'?item.static:ai;
    return {...item,ai,combined,runtime:item.observation?'risk':combined};
  });
  function measure(method){
    const count=(label,pred)=>result.filter(r=>r.expected===label&&pred(r[method])).length;
    return {total:result.length,exact:result.filter(r=>r.expected===r[method]).length,
      riskDetected:count('risk',x=>x==='risk'),riskMissed:count('risk',x=>x!=='risk'),
      falseAlerts:count('safe',x=>x==='risk'),alertsOnUnclear:count('unclear',x=>x==='risk'),
      abstentions:result.filter(r=>r[method]==='unclear').length};
  }
  return {model,hash,scope:'Авторские примеры. Для runtime применены тестовые объекты в Node.js. Внешней независимой разметки нет.',
    counts:Object.fromEntries(['risk','safe','unclear'].map(k=>[k,result.filter(r=>r.expected===k).length])),
    aiMs:data.batches.reduce((sum,b)=>sum+b.ms,0),
    metrics:Object.fromEntries(['static','ai','combined','runtime'].map(k=>[k,measure(k)])),rows:result};
}
export async function publish(experiment,data){
  const report=score(experiment,data);
  await writeFile(new URL('./result.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
  console.table(report.metrics);
  console.log(report.counts,report.aiMs,'ms');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  await publish(prepare(),JSON.parse(await readFile(artifact,'utf8')));
