import { fork } from 'node:child_process';
import { once } from 'node:events';
import { readFile,mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import type {Report} from '../src/model.ts';
import {graphicsRules} from '../src/graphics-rules.ts';

const port='0';
let url:string;
await mkdir('.test-data',{recursive:true});
await mkdir('reports',{recursive:true});
const base=await mkdtemp(resolve('.test-data/graphics-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:port,GAMECHECK_DATA:base}});
const cases: [string,string[],string?][]=[
  ['canvas-good',[]],['webgl-good',[]],
  ['canvas-text-overflow',['canvas.text_clipped'],'labels'],
  ['canvas-fixed',[],'labels'],
  ['webgl-context-lost',['webgl.context_lost'],'context'],
  ['webgl-fixed',[],'context'],
  ['canvas-clipped',['canvas.clipped']],
  ['canvas-overlay',['canvas.overlay']],
  ['canvas-blank',['canvas.blank']],
  ['canvas-hidden',['canvas.hidden']],
  ['canvas-aspect',['canvas.aspect']],
  ['canvas-animation',[]],['webgl-overlay',['canvas.overlay']],
  ['canvas-text-overflow',['canvas.text_clipped'],'labels']
];
async function run(name:string,projectId:string){
  const form=new FormData();
  form.set('projectId',projectId);form.set('profile','fixture-adapter');form.set('scope','menu');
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
    const png=await fetch(path+'/mobile');
    if(png.ok)await writeFile('.test-data/'+name+'.png',Buffer.from(await png.arrayBuffer()));
    return report;
  }
  throw Error('Нет ответа сервера');
}
try{
  [url]=await once(server,'message');
  const registry=await (await fetch(url+'/rules')).json();
  for(const id of Object.keys(graphicsRules))assert.equal(registry[id].group,'graphics');
  let duration=0;
  for(const [i,[name,expected,project]] of cases.entries()){
    const r=await run(name,project||name);
    const changes=r.changes.filter(c=>c.issue.group==='graphics');
    const actual=changes.filter(c=>!['unknown','resolved'].includes(c.change));
    const returned=i===cases.length-1;
    duration+=r.durationMs;
    await writeFile('reports/'+(returned?'canvas-returned':name)+'.json',JSON.stringify(r,null,2)+'\n');
    console.log(name,r.durationMs,r.runtime.layouts?.map(l=>l.graphics?.surfaces.map(s=>s.kind)),
      r.changes.map(c=>c.change+'/'+c.issue.checkId));
    assert.deepEqual(actual.map(c=>c.issue.checkId).sort(),expected.sort(),name);
    assert.equal(r.runtime.layouts?.length,2);
    assert.ok(r.runtime.layouts?.every(l=>l.screenshot&&l.graphics?.surfaces[0]?.kind===(name.startsWith('webgl')?'webgl':'2d')),name);
    assert.equal(r.checks.find(c=>c.group==='sdk')?.status,'passed',name);
    assert.ok(actual.every(c=>c.issue.view==='mobile'&&c.issue.box?.width!==undefined));
    if(name.endsWith('-good')||name.endsWith('-fixed')){
      assert.equal(r.active,0,name);
      assert.equal(r.extraChecks?.find(c=>c.group==='graphics')?.status,'passed',name);
    }
    if(name.endsWith('-fixed'))assert.ok(changes.some(c=>c.change==='resolved'));
    if(returned)assert.equal(changes[0].change,'returned');
  }
  console.log('Graphics OK',cases.length,'runs',duration,'ms');
}finally{
  const done=once(server,'exit');server.kill();await done;
  await rm(base,{force:true,recursive:true,maxRetries:3});
}
