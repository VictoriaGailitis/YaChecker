import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

await mkdir('.test-data',{recursive:true});
const input=[['A1','01-good'],['A2','03-missing'],['A3','01-good'],['B1','02-no-index'],['C1','02-no-index']];
async function series(mode){
  const base=await mkdtemp(resolve('.test-data/scheduling-'));
  const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base,GAMECHECK_QUEUE:mode}});
  try{
    const [url]=await Promise.race([once(server,'message'),once(server,'exit').then(()=>{throw Error('Server exit')})]);
    const get=async path=>{
      const response=await fetch(url+path);
      assert.ok(response.ok);
      return response.json();
    };
    assert.equal((await get('/runs')).scheduling,mode);
    const ids=new Map();
    const start=performance.now();
    for(const [key,name] of input){
      const form=new FormData();
      form.set('projectId',key[0]);form.set('scope','menu');form.set('profile','fixture-adapter');
      form.set('file',new Blob([await readFile('qa/builds/'+name+'.zip')]),name+'.zip');
      const res=await fetch(url+'/runs',{method:'POST',body:form});
      assert.equal(res.status,202);
      ids.set(key,(await res.json()).runId);
    }
    let pending=true;
    while(pending){
      assert.ok(performance.now()-start<120000,'Queue timeout');
      const states=await Promise.all([...ids.values()].map(id=>get('/runs/'+id)));
      assert.ok(states.every(s=>s.state!=='failed'));
      pending=states.some(s=>s.state!=='finished');
      if(pending)await wait(250);
    }
    const wallMs=Math.round(performance.now()-start);
    const runs=[];
    for(const [key,id] of ids){
      const r=await get('/runs/'+id+'/report');
      assert.equal(r.previousRunId,key==='A2'?ids.get('A1'):key==='A3'?ids.get('A2'):null);
      if(key==='A3')assert.ok(r.changes.some(c=>c.change==='resolved'&&c.issue.checkId==='resource.http'));
      runs.push({key,start:r.startedAt,waitMs:r.queueMs,workMs:r.durationMs,sha256:r.sha256});
    }
    runs.sort((a,b)=>a.start-b.start);
    assert.deepEqual(runs.map(r=>r.key),mode==='fifo'?['A1','A2','A3','B1','C1']:['A1','B1','C1','A2','A3']);
    for(let i=1;i<runs.length;i++)assert.ok(runs[i].start>=runs[i-1].start+runs[i-1].workMs-5);
    const t0=runs[0].start;
    for(const r of runs)r.start-=t0;
    console.log(mode,wallMs,runs.map(r=>[r.key,r.waitMs]));
    return {mode,wallMs,runs};
  }finally{
    if(server.exitCode===null&&server.signalCode===null){
      const done=once(server,'exit');server.kill();await done;
    }
    await rm(base,{recursive:true,force:true,maxRetries:3});
  }
}
const fifo=await series('fifo'),projects=await series('projects');
for(const a of fifo.runs)assert.equal(a.sha256,projects.runs.find(b=>b.key===a.key).sha256);
await writeFile('docs/queue.json',JSON.stringify({input,fifo,projects},null,2)+'\n');
