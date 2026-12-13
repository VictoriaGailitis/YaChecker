// Local smoke test. Never use a real scanner, model cache or production store.
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const build=new Blob([await readFile('qa/builds/01-good.zip')]);
await mkdir('.test-data',{recursive:true});
const base=await mkdtemp(resolve('.test-data/lite-'));
const env={...process.env,PORT:'0',GAMECHECK_DATA:base,
  CLAMSCAN_PATH:join(base,'missing','clamscan'),GAMECHECK_MODEL_DIR:join(base,'missing-model')};
for(const name of ['GAMECHECK_QUEUE','GAMECHECK_TEST_OBSERVE_MS','GAMECHECK_DSN','GAMECHECK_S3',
  'GAMECHECK_KEYS','GAMECHECK_ISOLATION','GAMECHECK_BUCKET','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY'])delete env[name];

async function withServer(args,check){
  const child=fork('src/server.ts',args,{env});
  try{
    const [url]=await Promise.race([once(child,'message',{signal:AbortSignal.timeout(15000)}),
      once(child,'exit').then(()=>{throw Error('Server stopped before startup')})]);
    const api=async(path,options={},expected=200)=>{
      const response=await fetch(url+path,{signal:AbortSignal.timeout(10000),...options});
      const data=await response.json();
      assert.equal(response.status,expected,path+' '+(data.error??response.status));
      return data;
    };
    const info=await api('/runs');
    assert.equal(info.scheduling,'fifo');
    assert.equal(info.scannerReady,false);
    assert.equal(info.modelAvailable,false);
    await check(info,api);
  }finally{
    if(child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill();await done}
  }
}

let saved;
try{
  await withServer([],async (info,api)=>{
    assert.equal(info.features.ml,false);
    assert.equal(info.runs.length,0);
    const submit=(fields,expected=202)=>{
      const body=new FormData();
      body.set('projectId','Lite');
      body.set('file',build,'01-good.zip');
      for(const [key,value] of Object.entries(fields))body.set(key,value);
      return api('/runs',{method:'POST',body},expected);
    };
    const run=async fields=>{
      const {runId}=await submit(fields);
      assert.ok(runId);
      const deadline=Date.now()+95000;
      while(Date.now()<deadline){
        const job=await api('/runs/'+runId);
        assert.notEqual(job.state,'failed',job.reason);
        if(job.report)return job.report;
        await wait(200);
      }
      throw Error('Timeout waiting for '+runId);
    };
    assert.match((await submit({aiContext:'true'},400)).error,/--ml/);
    assert.match((await submit({observationMs:'1700'},400)).error,/3, 5 .*10/);
    assert.equal((await api('/runs')).runs.length,0);
    const guarded=await run({});
    assert.equal(guarded.profile,'local');
    assert.equal(guarded.scan.status,'error');
    assert.equal(guarded.runtime.executionState,'skipped');
    for(const profile of ['fixture-adapter','trusted']){
      const report=await run({profile,observationMs:'3000'});
      assert.equal(report.scan.status,'skipped');
      assert.equal(report.observationMs,3000);
      assert.equal(report.runtime.windowMs,3000);
      assert.equal(report.runtime.executionState,'completed',report.runtime.reason);
      assert.ok(report.runtime.browser);
      assert.deepEqual(report.runtime.layouts.map(l=>l.view),['desktop','mobile']);
      assert.equal(report.context,undefined);
      assert.equal(report.runtime.study,undefined);
      assert.equal(report.active,0);
      const statuses=report.checks.map(c=>c.status);
      assert.deepEqual(statuses,profile==='fixture-adapter'?['passed','passed','passed','passed']:
        ['passed','inconclusive','passed','inconclusive']);
      console.log(profile,'Chromium',report.runtime.browser,report.durationMs+' ms',statuses.join(' / '));
      saved=report;
    }
  });
  // The report must survive a new process with only the same SQLite directory.
  await withServer(['--ml'],async (info,api)=>{
    assert.equal(info.features.ml,true);
    assert.equal(info.runs.length,3);
    assert.deepEqual(await api('/runs/'+saved.runId+'/report'),saved);
  });
  console.log('Lite OK · SQLite restart, Chromium, ML gate, absent model and scanner, observation window');
}finally{
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
