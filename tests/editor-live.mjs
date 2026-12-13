import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import api from '../editor/api.cjs';
import core from '../editor/core.cjs';

await mkdir('.test-data',{recursive:true});
const base=await mkdtemp(resolve('.test-data/editor-live-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
try{
  const [url]=await Promise.race([once(server,'message'),once(server,'exit').then(()=>{throw Error('server exited')})]);
  const client=api.localApi(Number(new URL(url).port));
  const root=resolve('qa/game');
  const plan=await api.inventory(resolve('qa'),root);
  const game=await api.snapshot(plan,true);
  const job=await client.submit(game,'Медоеды · VS Code','menu');
  const stages=new Set();
  const r=await client.report(job,m=>stages.add(m),AbortSignal.timeout(130000));
  assert.equal(r.scan.status,'clean',r.scan.reason);
  assert.equal(r.runtime.screenshot,true);
  assert.equal(core.parseReport(r,root).runId,r.runId);
  assert.ok(core.frames(r).some(s=>s.name==='screenshot'));
  const frame=await client.frame(job.runId,'screenshot');
  assert.ok(frame.length>5000);
  assert.equal((await api.snapshot(plan)).sourceHash,job.sourceHash);
  console.log({stages:[...stages],durationMs:r.durationMs,files:r.scan.files,bytes:frame.length});
}finally{
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
