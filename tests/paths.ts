import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import type {Report} from '../src/model.ts';
import {validatePathSeries} from './path-expectations.ts';
await mkdir('.test-data',{recursive:true});
await mkdir('reports',{recursive:true});
const base=await mkdtemp(resolve('.test-data/paths-'));
const boot=()=>fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
let server=boot();
const stop=async()=>{const done=once(server,'exit');server.kill();await done};
const suite=process.argv.length>2?process.argv.slice(2):['1','2','3','4','5','drift','guard'];
const results=new Map<string,Report>();
try{
  let [url]=await once(server,'message');
  for(const version of suite){
    const file='paths-'+version+'.zip';
    const form=new FormData();
    form.set('projectId','paths');form.set('scope','paths');form.set('profile','fixture-adapter');
    form.set('file',new Blob([new Uint8Array(await readFile('qa/builds/'+file))]),file);
    const res=await fetch(url+'/runs',{method:'POST',body:form});
    assert.equal(res.status,202);
    const path=url+'/runs/'+(await res.json()).runId;
    for(let i=0;i<585;i++){
      const run=await (await fetch(path)).json();
      assert.notEqual(run.state,'failed',run.reason);
      if(!run.report){await wait(200);continue}
      const r:Report=await (await fetch(path+'/report')).json();
      results.set(version,r);
      await writeFile('reports/paths-'+version+'.json',JSON.stringify(r,null,2)+'\n');
      console.log(version,r.durationMs,r.changes.map(c=>c.change+'/'+c.issue.checkId),r.runtime.reason);
      for(const g of r.runtime.maps||[]){
        console.log(g.view,g.nodes.length,g.clicks,g.edges.map(e=>e.keys.join('/')),g.stops,g.limited,g.replays.map(p=>p.state));
        for(const n of g.nodes){
          const pic=await fetch(path+'/route-'+g.view[0]+n.id);
          assert.equal(pic.status,200);
          assert.equal(pic.headers.get('content-type'),'image/png');
          await pic.arrayBuffer();
        }
      }
      assert.equal((await fetch(path+'/route-d99')).status,404);
      break;
    }
    assert.ok(results.has(version));
    if(version==='3'){await stop();server=boot();[url]=await once(server,'message')}
  }
  validatePathSeries(results);
}finally{await stop();await rm(base,{recursive:true,force:true,maxRetries:3})}
