import {fork} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import type {Report} from '../src/model.ts';

await mkdir('.test-data',{recursive:true});
await mkdir('reports',{recursive:true});
const base=await mkdtemp(resolve('.test-data/explore-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
const suites=['explore-broken','explore-fixed','webgl-good','canvas-good','explore-pixi','explore-idle','explore-error','explore-contrast','explore-unsafe','explore-ambiguous'];
const collected=new Map<string,Report>();
try{
  const [url]=await once(server,'message');
  for(const name of process.argv.length>2?process.argv.slice(2):suites){
    const form=new FormData();
    form.set('projectId',name==='explore-fixed'?'explore-broken':name);
    form.set('scope','explore');form.set('profile','fixture-adapter');
    form.set('file',new Blob([new Uint8Array(await readFile('qa/builds/'+name+'.zip'))]),name+'.zip');
    const res=await fetch(url+'/runs',{method:'POST',body:form});
    assert.equal(res.status,202);
    const path=url+'/runs/'+(await res.json()).runId;
    for(let i=0;i<650;i++){
      const run=await (await fetch(path)).json();
      assert.notEqual(run.state,'failed',run.reason);
      if(!run.report){await wait(165);continue}
      const r:Report=await (await fetch(path+'/report')).json();
      assert.equal(r.scope,'explore');
      collected.set(name,r);
      const out=name.startsWith('explore-')?name:'explore-'+name;
      await writeFile('reports/'+out+'.json',JSON.stringify(r,null,2)+'\n');
      console.log(name,r.durationMs,r.changes.map(c=>c.change+'/'+c.issue.checkId));
      for(const l of r.runtime.layouts||[]){
        const t=l.exploration;
        console.log(l.view,t?.engines,t?.menu.buttons.map(c=>[c.label,c.source,c.hit]),t?.steps.map(s=>s.reaction),t?.reason,t?.limitation||t?.ocrError||l.reason);
        for(const s of t?.steps||[]){
          const response=await fetch(path+'/frame-'+l.view[0]+s.frame);
          assert.equal(response.status,200);
          await writeFile('.test-data/'+out+'-'+l.view+s.frame+'.png',Buffer.from(await response.arrayBuffer()));
        }
      }
      const traces=r.runtime.layouts!.map(l=>l.exploration!);
      assert.equal(traces.length,2);
      assert.equal(r.ruleResults?.filter(c=>c.group==='explore').length,5);
      const cards=(id:string)=>r.changes.filter(c=>c.issue.checkId===id);
      assert.ok(traces.every(t=>!t.limitation&&!t.ocrError&&t.steps.length<=2));
      assert.equal(r.checks.find(c=>c.group==='sdk')?.status,'passed');
      if(name==='explore-broken'){
        assert.equal(traces[1].steps.length,0);
        assert.equal(traces[0].steps[0].source,'Phaser');
        assert.equal(cards('vision.missing')[0].issue.view,'desktop');
        assert.equal(cards('scene.hit_area')[0].issue.view,'mobile');
        assert.equal((await fetch(path+'/frame-m1')).status,404);
      }else if(name==='explore-fixed'){
        assert.ok(traces.every(t=>t.steps.length===2&&t.steps.every(s=>s.reaction==='changed')));
        if(collected.has('explore-broken')){
          for(const id of ['vision.missing','scene.hit_area'])assert.equal(cards(id)[0].change,'resolved');
        }
        assert.ok(!r.changes.some(c=>c.issue.group==='explore'&&c.change!=='resolved'));
      }else if(['webgl-good','canvas-good','explore-pixi'].includes(name)){
        const source=name==='webgl-good'?'OCR':name==='canvas-good'?'Canvas 2D':'PixiJS';
        assert.ok(traces.every(t=>t.steps[0]?.source===source&&t.steps[0].reaction==='changed'));
        assert.ok(!r.changes.some(c=>c.issue.group==='explore'));
      }else if(name==='explore-unsafe'||name==='explore-ambiguous'){
        assert.ok(traces.every(t=>!t.steps.length&&!!t.reason));
        assert.equal(cards('js.uncaught').length,0);
        assert.equal(r.ruleResults?.find(c=>c.checkId==='explore.response')?.status,'inconclusive');
      }else if(name==='explore-error'){
        assert.ok(traces.every(t=>t.steps[0]?.reaction==='error'));
        assert.equal(cards('js.uncaught').length,1);
      }else{
        assert.equal(cards('vision.contrast').length,name==='explore-contrast'?2:0);
        assert.equal(cards('explore.response').length,2);
        assert.ok(cards('explore.response').every(c=>c.issue.review));
      }
      break;
    }
    assert.ok(collected.has(name));
  }
}finally{
  const done=once(server,'exit');server.kill();await done;
  await rm(base,{recursive:true,force:true,maxRetries:3});
}
