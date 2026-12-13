// Independent browser mutations. Never read from or write to the user's history.
import JSZip from 'jszip';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

await mkdir('.test-data',{recursive:true});
const expected=[
  ['fetch и исключение','resource.http','js.uncaught'],
  ['Успех из другой строки'],
  ['Успех из исходной точки fetch'],
  ['Ошибки только на телефоне','resource.http','js.uncaught'],
  ['Два необработанных Promise','js.unhandled_rejection','js.unhandled_rejection'],
  ['Два throw в одной функции','js.uncaught','js.uncaught'],
  ['Остался второй throw','js.uncaught'],
  ['Отказ init без catch','sdk.ready','js.unhandled_rejection'],
  ['Исключение через 4 секунды','js.uncaught'],
  ['Повтор с более коротким окном']
];
const cases=[];
function measure(report){
  const [name,...wanted]=expected[cases.length];
  const active=report.changes.filter(c=>['first','persistent','new','returned'].includes(c.change)&&!c.issue.review);
  const actual=active.map(c=>c.issue.checkId);
  const missing=wanted.slice(),extra=[];
  for(const id of actual){
    const at=missing.indexOf(id);
    if(at<0)extra.push(id);else missing.splice(at,1);
  }
  cases.push({name,expected:wanted,actual,missing,extra,
    resolved:report.changes.filter(c=>c.change==='resolved').length,
    unknown:report.changes.filter(c=>c.change==='unknown').length,
    inconclusive:report.checks.filter(c=>c.status==='inconclusive').length,
    durationMs:report.durationMs,observationMs:report.runtime.windowMs});
  assert.equal(actual.length,report.active);
}
const base=await mkdtemp(resolve('.test-data/stability-'));
const server=fork('src/server.ts',[],{env:{...process.env,GAMECHECK_DATA:base,PORT:'0',GAMECHECK_TEST_OBSERVE_MS:'1700'}});
try{
  const [url]=await once(server,'message');
  const original=await readFile('qa/builds/01-good.zip');
  async function run(project,code,{sdk,ms}={}){
    const game=await JSZip.loadAsync(original);
    game.file('game.js',(await game.file('game.js').async('string'))+'\n'+code);
    if(sdk)game.file('sdk.js',sdk);
    const form=new FormData();
    form.set('projectId',project);
    form.set('profile',sdk?'trusted':'fixture-adapter');
    form.set('scope','menu');
    if(ms)form.set('observationMs',String(ms));
    form.set('file',new Blob([await game.generateAsync({type:'nodebuffer'})]),project+'.zip');
    const submitted=await (await fetch(url+'/runs',{method:'POST',body:form})).json();
    assert.ok(submitted.runId,JSON.stringify(submitted));
    for(let i=0;i<400;i++){
      const item=await (await fetch(url+'/runs/'+submitted.runId)).json();
      if(item.state==='failed')throw Error(item.reason);
      if(item.report){
        const report=item.report;
        assert.equal(report.runtime.executionState,'completed',report.runtime.reason);
        assert.equal(report.runtime.windowMs,ms??1700);
        measure(report);
        console.log(project,report.durationMs+' ms',report.changes.map(c=>[c.issue.checkId,c.change,c.issue.location,c.issue.count??1]));
        return report;
      }
      await wait(250);
    }
    throw Error('Нет отчёта для '+project);
  }
  const broken=await run('dynamic','fetch("new-decor-77.jpg");setTimeout(()=>{throw Error("New menu issue #77")},80);');
  assert.equal(broken.active,2);
  assert.ok(broken.changes.every(c=>(c.issue.count??1)===1));
  const missing=broken.changes.find(c=>c.issue.checkId==='resource.http').issue;
  assert.match(missing.location,/game\.js:\d+:\d+/);
  assert.match(missing.evidence,/new-decor-77\.jpg.*404/);
  const unrelated=await run('dynamic','\nfetch("assets/Hero.svg");');
  assert.equal(unrelated.changes.find(c=>c.issue.checkId==='resource.http').change,'unknown');
  const fixed=await run('dynamic','fetch("assets/Hero.svg");');
  const repaired=fixed.changes.find(c=>c.issue.checkId==='resource.http');
  assert.equal(repaired.change,'resolved');
  assert.match(repaired.reason,/Hero\.svg.*200/);
  const mobile=await run('mobile','if(innerWidth<500){fetch("phone-missing.png");setTimeout(()=>{throw Error("Phone only")},80);document.title="Phone trigger"}');
  assert.equal(mobile.active,2);
  assert.ok(mobile.changes.every(c=>c.issue.view==='mobile'));
  assert.deepEqual(mobile.checks.map(c=>c.status),['passed','problem','problem','passed']);
  const rejections=await run('promises','Promise.reject("failed to load");Promise.reject(new Error("Second failure"));');
  assert.equal(rejections.active,2);
  assert.ok(rejections.changes.every(c=>c.issue.checkId==='js.unhandled_rejection'&&!c.issue.count));
  const double='function failFrom(a){ if(a)throw Error("Bad cell");else throw Error("Bad cell") };';
  const duplicates=await run('duplicate',double+'setTimeout(()=>failFrom(1),40);setTimeout(()=>failFrom(0),90);');
  assert.equal(duplicates.active,2);
  assert.equal(new Set(duplicates.changes.map(c=>c.issue.location)).size,2);
  const one=await run('duplicate',double+'setTimeout(()=>failFrom(0),90);');
  assert.equal(one.changes.find(c=>c.change==='persistent').issue.fingerprint,duplicates.changes[1].issue.fingerprint);
  assert.equal(one.changes.find(c=>c.change==='resolved').issue.location,duplicates.changes[0].issue.location);
  const rejected=await run('sdk','',{sdk:'window.YaGames={init(){return Promise.reject(Error("Initialization refused"))}}'});
  assert.equal(rejected.checks[3].status,'problem');
  assert.match(rejected.changes.find(c=>c.issue.checkId==='sdk.ready').issue.evidence,/Initialization refused/);
  const late=await run('delayed','setTimeout(()=>{throw Error("late at 4s")},4000);',{ms:5000});
  assert.equal(late.active,1);
  assert.match(late.changes[0].issue.evidence,/late at 4s/);
  const shorter=await run('delayed','',{ms:3000});
  assert.equal(shorter.changes[0].change,'unknown');
  assert.equal(cases.length,expected.length);
  const sum=fn=>cases.reduce((n,c)=>n+fn(c),0);
  const totals={builds:cases.length,expected:sum(c=>c.expected.length),found:sum(c=>c.actual.length-c.extra.length),
    missed:sum(c=>c.missing.length),falsePositives:sum(c=>c.extra.length),
    inconclusive:sum(c=>c.inconclusive),resolved:sum(c=>c.resolved),unknown:sum(c=>c.unknown),
    durationMs:sum(c=>c.durationMs)};
  const methodology='По каждому ZIP сопоставляем активные карточки с ожидаемыми ID с учётом кратности. Повтор в следующем билде считается заново. Отказ init и необработанный Promise — два разных сигнала. Неопределённые изменения считаем отдельно от непроверенных основных групп.';
  await mkdir('reports/stability',{recursive:true});
  await writeFile('reports/stability/summary.json',JSON.stringify({methodology,totals,cases},null,2)+'\n');
  console.log(totals);
  assert.equal(totals.missed+totals.falsePositives,0);
  console.log('Browser stability checks passed.');
}finally{
  if(server.exitCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
