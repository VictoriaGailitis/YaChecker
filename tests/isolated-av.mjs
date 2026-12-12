// Use a fresh history so the controlled detection is always "new" across test runs.
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
await mkdir('.test-data',{recursive:true});
const base=await mkdtemp(resolve('.test-data/migration-av-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
try{
  const [origin]=await Promise.race([once(server,'message'),once(server,'exit').then(()=>{throw Error('Server exited')})]);
  const child=fork('tests/clamav.ts',[],{env:{...process.env,PORT:new URL(origin).port}});
  const [code]=await once(child,'exit');
  if(code!==0)throw Error('ClamAV integration failed');
}finally{
  if(server.exitCode===null&&server.signalCode===null){
    const exited=once(server,'exit');
    server.kill();
    await exited;
  }
  await rm(base,{recursive:true,force:true,maxRetries:3});
}
