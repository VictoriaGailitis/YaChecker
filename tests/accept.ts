import { fork } from 'node:child_process';
import { readFile,mkdir,writeFile,mkdtemp,rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import type { Report } from '../src/model.ts';
const port='0';
let url='';
const core=process.argv.includes('--core');
const output=core?'reports/core':'reports';
await mkdir(output,{recursive:true});
await mkdir('.test-data',{recursive:true});
const base=await mkdtemp(resolve('.test-data/run-'));
async function start(){
  const child=fork('src/server.ts',[],{env:{...process.env,PORT:port,GAMECHECK_DATA:base,CLAMSCAN_PATH:resolve(base,'absent-clamscan')}});
  [url]=await Promise.race([once(child,'message'),once(child,'exit').then(()=>{throw Error('server exit')})]);
  return child;
}
let child=await start();
async function stop(){const done=once(child,'exit');child.kill();await done}
const bytes=(name:string)=>readFile('qa/builds/'+name+'.zip');
async function submit(name:string,projectId:string,content?:Buffer,profile='fixture-adapter',scope='menu'){
  const form=new FormData();
  form.set('projectId',projectId);
  form.set('profile',profile);
  form.set('scope',scope);
  form.set('file',new Blob([new Uint8Array(content||await bytes(name))]),name+'.zip');
  const res=await fetch(url+'/runs',{method:'POST',body:form});
  const data=await res.json();
  assert.equal(res.status,202,JSON.stringify(data));
  return data.runId as string;
}
async function collect(id:string,name:string){
  const path=url+'/runs/'+id;
  for(let n=0;n<1400;n++){
    const status=await (await fetch(path)).json();
    assert.notEqual(status.state,'failed',status.reason);
    if(status.report){
      const report:Report=await (await fetch(path+'/report')).json();
      assert.deepEqual(status.report,report);
      console.log(name,report.durationMs,report.checks.map(c=>({passed:'P',problem:'F',inconclusive:'U'})[c.status]).join(''),report.changes.map(c=>c.change+'/'+c.issue.checkId).join(','));
      await writeFile(output+'/'+name+'.json',JSON.stringify(report,null,2)+'\n');
      return report;
    }
    await wait(150);
  }
  throw Error('Очередь зависла');
}
const run=async(name:string,project=randomUUID() as string,content?:Buffer,profile?:string,scope?:string)=>
  collect(await submit(name,project,content,profile,scope),name);

try{
  const cases=Object.keys(JSON.parse(await readFile('qa/expected.json','utf8')).tests);
  const ids=[];
  for(const name of cases.slice(0,3))ids.push(await submit(name,randomUUID()));
  assert.equal((await (await fetch(url+'/runs')).json()).runs.filter((r:any)=>r.state==='running').length,1);
  for(const [i,id] of ids.entries())await collect(id,cases[i]);
  let v1:Report|undefined;
  for(const name of cases.slice(3)){
    const report=await run(name,name.startsWith('v')?'history':randomUUID());
    if(name==='10-duplicates')assert.equal(report.changes[0].issue.count,3);
    if(name==='v1')v1=report;
    if(name==='v3'){await stop();child=await start()}
  }
  assert.deepEqual(await (await fetch(url+'/runs/'+v1!.runId+'/report')).json(),v1);
  if(!core){
  assert.equal((await run('v5-repeat','history',await bytes('v5'))).changes[0].change,'persistent');
  assert.equal((await run('v5-independent','isolated',await bytes('v5'))).changes[0].change,'first');
  const clicked=await run('click','extra',await bytes('12-after-click'),'fixture-adapter','start');
  assert.ok(clicked.changes.some(c=>c.issue.evidence.includes('Level unavailable')));
  const original=await bytes('01-good');
  const noSdk=await run('no-sdk','extra',original,'trusted');
  assert.equal(noSdk.checks[3].status,'inconclusive');
  assert.equal(noSdk.active,0);
  const noAV=await run('no-av','extra',original,'local');
  assert.equal(noAV.scan.status,'error');
  assert.equal(noAV.runtime.executionState,'skipped');
  const external=new JSZip().file('index.html','<main>Demo</main><img src="https://example.invalid/asset.png">');
  const denied=await run('blocked','extra',await external.generateAsync({type:'nodebuffer'}),'trusted');
  assert.equal(denied.active,0);
  assert.equal(denied.checks[1].status,'inconclusive');
  assert.ok(denied.runtime.events.some(e=>e.type==='blocked'));
  const token=randomUUID().slice(0,7);
  const zip=await JSZip.loadAsync(original);
  const html=await zip.file('index.html')!.async('string');
  zip.file('index.html',html.replace('assets/Hero.svg','assets/'+token+'.svg'));
  zip.file('game.js',await zip.file('game.js')!.async('string')+'\nsetTimeout(()=>{throw Error("Облако '+token+'")},50)');
  const a=await run('mutation-a','jury',await zip.generateAsync({type:'nodebuffer'}));
  assert.equal(a.active,2);
  assert.ok(a.changes.every(c=>c.issue.evidence.includes(token)));
  zip.file('index.html',html);
  const b=await run('mutation-b','jury',await zip.generateAsync({type:'nodebuffer'}));
  assert.deepEqual(b.changes.map(c=>c.change),['persistent','resolved']);
  const c=await run('mutation-c','jury',original);
  assert.deepEqual(c.changes.map(c=>c.change),['resolved']);
  const interrupted=await submit('01-good','restart');
  const queued=await submit('02-no-index','restart');
  await stop();
  child=await start();
  assert.equal((await (await fetch(url+'/runs/'+interrupted)).json()).state,'failed');
  assert.equal((await collect(queued,'recovered')).checks[0].status,'problem');
  console.log('Дополнительные сценарии пройдены');
  }
}finally{await stop();await rm(base,{recursive:true,force:true,maxRetries:4})}
