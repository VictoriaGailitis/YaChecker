import {fork} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import type {Report} from '../src/model.ts';

await mkdir('.test-data',{recursive:true});
await mkdir('reports',{recursive:true});
const base=await mkdtemp(resolve('.test-data/behavior-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
const suites=['code','clean','broken','fixed','reset','sdk','login','map'];
const reports=new Map<string,Report>();
try{
  const [url]=await once(server,'message');
  for(const name of process.argv.length>2?process.argv.slice(2):suites){
    const file='behavior-'+name+'.zip';
    const form=new FormData();
    form.set('projectId',name==='fixed'?'broken':name==='clean'?'code':name);
    form.set('scope','behavior');form.set('profile',name==='sdk'?'yandex-dev':'fixture-adapter');
    form.set('file',new Blob([new Uint8Array(await readFile('qa/builds/'+file))]),file);
    const res=await fetch(url+'/runs',{method:'POST',body:form});
    assert.equal(res.status,202);
    const path=url+'/runs/'+(await res.json()).runId;
    for(let i=0;i<800;i++){
      const run=await (await fetch(path)).json();
      assert.notEqual(run.state,'failed',run.reason);
      if(!run.report){await wait(170);continue}
      const r:Report=await (await fetch(path+'/report')).json();
      reports.set(name,r);
      await writeFile('reports/behavior-'+name+'.json',JSON.stringify(r,null,2)+'\n');
      const d=r.runtime.study;
      console.log(name,r.durationMs,r.changes.map(c=>c.change+'/'+c.issue.checkId),r.runtime.reason,
        d?.activity.storage,d?.code.semgrep.reason,d?.code.retire.reason,d?.activity.error);
      if(d?.activity.rotation?.screenshot)assert.equal((await fetch(path+'/wide')).status,200);
      break;
    }
    assert.ok(reports.has(name));
  }
  for(const [name,r] of reports){
    assert.equal(r.scope,'behavior');
    assert.equal(r.ruleResults?.filter(c=>c.group==='behavior').length,11);
    assert.equal(r.checks[3].status,'passed');
    const study=r.runtime.study!;
    assert.ok(study.activity.rotation?.screenshot);
    assert.equal(study.activity.error,undefined);
    for(const s of [study.code.retire,study.code.semgrep]){
      assert.equal(s.reason,undefined);
      assert.ok(s.scanned.includes('game.js'));
    }
    const ids=r.changes.filter(c=>c.issue.group==='behavior').map(c=>c.issue.checkId).sort();
    const changed=(id:string)=>r.changes.find(c=>c.issue.checkId===id);
    if(name==='broken'||name==='fixed'&&reports.has('broken')){
      assert.deepEqual(ids,['ads','audio','language','pause','rotation','storage'].map(k=>'behavior.'+k));
      assert.ok(ids.every(id=>changed(id)?.change===(name==='broken'?'first':'resolved')));
      assert.match(changed('behavior.storage')!.issue.evidence,/boot.js#main → progress.js#restore/);
      assert.equal(study.activity.storage.length,3);
      if(name==='fixed')assert.ok(study.activity.storage.every(e=>e.result==='same'));
    }
    if(name==='code'||name==='clean'&&reports.has('code')){
      assert.deepEqual(ids,['audit.network','audit.retire','audit.semgrep','audit.webgl_guard']);
      assert.ok(ids.every(id=>changed(id)?.change===(name==='code'?'first':'resolved')));
      assert.match(changed('audit.network')!.issue.evidence,/заблокирован стендом/);
    }
    if(name==='reset'){
      assert.deepEqual(study.activity.storage.filter(s=>s.result==='reset').map(s=>s.kind).sort(),['IndexedDB','SDK']);
      assert.deepEqual(ids,['behavior.storage','behavior.storage']);
    }
    if(name==='sdk'){
      assert.match(r.runtime.sdkMode!,/Yandex SDK Dev/);
      assert.equal(study.activity.storage.find(s=>s.kind==='SDK')?.result,'same');
      assert.deepEqual(ids,[]);
    }
    if(name==='login'){
      assert.deepEqual(ids,['behavior.signin']);
      assert.ok(!study.activity.started);
    }
    if(name==='map')assert.match(changed('js.uncaught')!.issue.evidence,/src\/level.ts:6:1/);
  }
  console.log('Behavior OK',reports.size);
}finally{
  const done=once(server,'exit');server.kill();await done;
  await rm(base,{recursive:true,force:true,maxRetries:3});
}
