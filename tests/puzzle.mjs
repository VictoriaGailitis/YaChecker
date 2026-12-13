import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

await mkdir('.test-data',{recursive:true});
await mkdir('reports/puzzle',{recursive:true});
const expected=JSON.parse(await readFile('qa/puzzle/expected.json','utf8'));
const base=await mkdtemp(resolve('.test-data/puzzle-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
try{
  const [url]=await Promise.race([once(server,'message'),once(server,'exit').then(()=>{throw Error('server exited')})]);
  let prior=null;
  for(const [name,changes] of Object.entries(expected)){
    const file=name+'.zip',body=await readFile('qa/puzzle/builds/'+file);
    const data=new FormData();
    data.set('projectId','Числовая тропа');
    data.set('profile','fixture-adapter');
    data.set('scope','menu');
    data.set('file',new Blob([body]),file);
    const res=await fetch(url+'/runs',{method:'POST',body:data});
    assert.equal(res.status,202);
    const path=url+'/runs/'+(await res.json()).runId;
    let done=false;
    for(let i=0;i<500;i++){
      const job=await (await fetch(path)).json();
      assert.notEqual(job.state,'failed',job.reason);
      if(!job.report){await wait(200);continue}
      const report=await (await fetch(path+'/report')).json();
      assert.equal(report.sha256,createHash('sha256').update(body).digest('hex'));
      assert.equal(report.previousRunId,prior);
      assert.equal(report.runtime.executionState,'completed');
      const observed=report.changes.map(c=>c.change+'/'+c.issue.checkId).sort();
      console.log(name,report.durationMs,observed);
      assert.deepEqual(observed,[...changes].sort());
      assert.equal(report.active,changes.filter(c=>!c.startsWith('resolved/')).length);
      assert.equal(report.reviews,0);
      const resource=report.changes.find(c=>c.issue.checkId==='resource.http');
      if(resource){
        assert.match(resource.issue.evidence,/badges\/trail\.svg.*404/);
        if(resource.change==='resolved')assert.match(resource.reason,/200/);
      }
      for(const c of report.changes.filter(c=>c.issue.group==='js')){
        assert.match(c.issue.location,/trail\.js:\d+:/);
        assert.match(c.issue.evidence,/Trail (seed unavailable|overlay failed)/);
      }
      await writeFile('reports/puzzle/'+name+'.json',JSON.stringify(report,null,2)+'\n');
      prior=report.runId;
      done=true;
      break;
    }
    assert.ok(done,'Превышено время проверки '+name);
  }
}finally{
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:3});
}
