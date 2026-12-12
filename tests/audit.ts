import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFile,mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import type {Report} from '../src/model.ts';
import {registry} from '../src/registry.ts';
const extraRules=Object.fromEntries(Object.entries(registry).filter(([,r])=>['code','layout'].includes(r.group)));

const port='0';
let url:string;
await mkdir('.test-data',{recursive:true});
await mkdir('reports',{recursive:true});
const base=await mkdtemp(resolve('.test-data/audit-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:port,GAMECHECK_DATA:base}});
const covered=new Set<string>();
async function run(name:string,expected:string[],projectId=name){
  const form=new FormData();
  form.set('projectId',projectId);
  form.set('profile','fixture-adapter');
  form.set('scope','menu');
  form.set('file',new Blob([new Uint8Array(await readFile('qa/builds/'+name+'.zip'))]),name+'.zip');
  const res=await fetch(url+'/runs',{method:'POST',body:form});
  assert.equal(res.status,202);
  const path=url+'/runs/'+(await res.json()).runId;
  for(let n=0;n<650;n++){
    const record=await (await fetch(path)).json();
    assert.notEqual(record.state,'failed',record.reason);
    if(!record.report){await wait(160);continue}
    const report:Report=await (await fetch(path+'/report')).json();
    assert.deepEqual(report,record.report);
    await writeFile('reports/'+name+'.json',JSON.stringify(report,null,2)+'\n');
    const changes=report.changes.filter(c=>['code','layout'].includes(c.issue.group));
    const actual=changes.map(c=>c.change+'/'+c.issue.checkId);
    console.log(name,report.durationMs,actual);
    assert.deepEqual(actual.sort(),expected.sort());
    for(const c of changes){
      if(!['resolved','unknown'].includes(c.change))covered.add(c.issue.checkId);
      if(c.issue.group==='code')assert.match(c.issue.location,/\.[a-z]+:\d+:\d+$/);
      assert.ok(c.issue.checkId in registry);
    }
    assert.equal(report.checks.length,4);
    assert.equal(report.extraChecks?.filter(c=>c.group!=='graphics').flatMap(c=>c.rules).length,Object.keys(extraRules).length);
    return report;
  }
  throw Error('Сервер не ответил');
}
try{
  [url]=await once(server,'message');
  assert.deepEqual(await (await fetch(url+'/rules')).json(),JSON.parse(JSON.stringify(registry)));
  const a=await run('audit1',['first/html.duplicate_id','first/js.storage_reset','first/layout.covered'],'story');
  assert.equal(a.active,2);
  assert.equal(a.reviews,1);
  const hit=a.changes.find(c=>c.issue.view)?.issue;
  assert.equal(hit?.view,'mobile');
  assert.match(hit!.evidence,/#banner/);
  assert.ok(hit?.box?.width);
  for(const [path,width] of [['screenshot',960],['mobile',375]] as const){
    const bytes=Buffer.from(await (await fetch(url+'/runs/'+a.runId+'/'+path)).arrayBuffer());
    assert.equal(bytes.readUInt32BE(16),width);
  }
  await run('audit2',['resolved/html.duplicate_id','persistent/js.storage_reset','resolved/layout.covered','new/layout.clipped'],'story');
  const clean=await run('audit3',['resolved/js.storage_reset','resolved/layout.clipped'],'story');
  assert.ok(clean.extraChecks?.every(c=>c.status==='passed'));
  assert.equal(clean.active,0);
  await run('audit4',['returned/layout.covered'],'story');
  const signs=await run('audit-code',['first/html.sdk_url','first/html.external_resource','first/code.external_link','first/js.external_auth','first/js.dynamic_code']);
  assert.equal(signs.reviews,4);
  const scroll=await run('audit-scroll',['first/layout.scroll']);
  assert.equal(scroll.runtime.layouts?.[0].issues[0].view,'desktop');
  const canvas=await run('audit-canvas',['unknown/layout.covered'],'story');
  assert.equal(canvas.checks[3].status,'passed');
  assert.equal(canvas.extraChecks?.[1].status,'inconclusive');
  const missed=await run('audit-partial',['unknown/js.external_auth','unknown/js.dynamic_code','resolved/html.sdk_url','resolved/html.external_resource','resolved/code.external_link'],'audit-code');
  assert.equal(missed.extraChecks?.[0].executionState,'interrupted');
  assert.deepEqual([...covered].sort(),Object.keys(extraRules).sort());
  console.log('Audit OK',covered.size,'rules');
}finally{
  const done=once(server,'exit');server.kill();await done;
  await rm(base,{force:true,recursive:true,maxRetries:3});
}
