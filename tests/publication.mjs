import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
function requestMissing(){return process.argv.includes('offline')}
const out='reports/publication';
await mkdir(out,{recursive:true});
await mkdir('.test-data',{recursive:true});
const base=await mkdtemp(resolve('.test-data/release-run-'));
const server=fork ('src/server.ts',['--ml'],{env:{...process.env,...(requestMissing()?{GAMECHECK_MODEL_DIR:resolve(base,'absent-model')}:{}),PORT:'0',GAMECHECK_DATA:base}});
const request=process.argv.slice(2);
const args=request.length?request:['publication','context','combined'];
const ids=new Map();
try{
  const [url]=await Promise.race([once(server,'message'),once(server,'exit').then(()=>{throw Error('Server exited')})]);
  const registry=await (await fetch(url+'/rules')).json();
  const count=src=>Object.values(registry).filter(r=>r.source===src).length;
  assert.equal(count('publication'),25);assert.equal(count('context'),6);
  async function check(name,game,media,ai,project,profile='fixture-adapter'){
    const data=new FormData();
    const add=async(key,file)=>data.append(key,new Blob([await readFile('qa/publication/builds/'+file+'.zip')]),file+'.zip');
    data.set('projectId',project);data.set('profile',profile);data.set('scope',ai?'behavior':profile==='local'?'menu':'explore');
    if(ai)data.set('aiContext','true');
    await add('file',game);
    if(media)await add('publication',media);
    const resp=await fetch(url+'/runs',{method:'POST',body:data});
    const body=await resp.json();
    assert.equal(resp.status,202,JSON.stringify(body));
    const path=url+'/runs/'+body.runId;
    const start=Date.now();
    while(Date.now()-start<198000){
      const job=await (await fetch(path)).json();
      assert.notEqual(job.state,'failed',job.reason);
      if(!job.report){await wait(300);continue}
      const r=await (await fetch(path+'/report')).json();
      assert.deepEqual(r,job.report);
      assert.equal(r.previousRunId,ids.get(project)||null);
      ids.set(project,r.runId);
      assert.equal(r.ruleResults.length,Object.keys(registry).length);
      await writeFile(out+'/'+name+'.json',JSON.stringify(r,null,2)+'\n');
      console.log(name,r.durationMs,r.active,r.reviews,r.runtime.reason,r.publication?.reason,r.context?.reason,
        r.changes.map(c=>c.change+'/'+c.issue.checkId).join(' '),
        r.context?.rows.map(c=>[c.kind,c.choice||c.error,c.observation||''].join('/')).join(' '));
      return r;
    }
    throw Error('Run did not finish');
  }
  const has=(r,id,state)=>r.changes.some(c=>c.issue.checkId===id&&c.change===state);
  if(args.includes('publication')){
    const suite=[];
    for(const v of [1,2,0,3,4]){
      const r=await check(v?'release-'+v:'omitted','release-'+(v||2),v?'media-'+v:null,false,'Карточка');
      suite.push(r);
    }
    const [a,b,skipped,c,d]=suite;
    for(const id of ['cover','rating','locales','catalog','case','about','platforms','duplicates','motion','video','wording'])
      assert.ok(has(a,'publication.'+id,'first'),id);
    assert.ok(has(b,'publication.cover','persistent'));
    assert.ok(has(b,'publication.video','resolved'));
    assert.ok(has(b,'publication.locales','resolved'));
    assert.ok(has(b,'publication.short','new'));
    assert.ok(has(b,'publication.screens','new'));
    assert.ok(has(b,'js.uncaught','new'));
    assert.ok(has(skipped,'publication.cover','unknown'));
    assert.ok(has(c,'publication.cover','resolved'));
    assert.ok(has(c,'js.uncaught','resolved'));
    assert.equal(c.active,0);
    assert.ok(has(d,'publication.cover','returned'));
    assert.equal(d.active,1);
    assert.ok(a.publication.media.some(m=>m.video?.black&&m.video.frozen));
    assert.ok(c.publication.media.some(m=>m.video?.duration===4));
    assert.ok(c.publication.media.every(m=>typeof m.ocr==='string'));
  }
  if(args.includes('context')){
    const series=[];
    for(const key of ['broken','fixed','unclear','returned']){
      const r=await check('context-'+key,'context-'+key,null,true,'Контекст');
      series.push(r);
    }
    for(const [i,r] of series.entries()){
      assert.equal(r.context.reason,undefined);
      assert.deepEqual(r.context.rows.map(row=>row.kind).sort(),['ads','audio','login','redirect','storage','webgl']);
      assert.ok(r.context.rows.every(row=>row.choice&&row.tokens>0&&!('code' in row)));
      assert.ok(r.changes.filter(c=>c.issue.group==='context').every(c=>c.issue.review));
      const storage=r.context.rows.find(row=>row.kind==='storage');
      assert.equal(storage.observation,['reset','same','same','reset'][i]);
    }
    assert.ok(has(series[0],'behavior.storage','first'));
    assert.ok(has(series[1],'behavior.storage','resolved'));
    // The uncalled function in v3 reintroduces a static warning. Only v4 actually resets the value.
    assert.ok(has(series[2],'behavior.storage','returned'));
    assert.match(series[2].changes.find(c=>c.issue.checkId==='behavior.storage').issue.evidence,/потеря данных не подтверждена/);
    assert.ok(has(series[3],'behavior.storage','persistent'));
    assert.match(series[3].changes.find(c=>c.issue.checkId==='behavior.storage').issue.evidence,/положительное значение стало нулём/);
  }
  if(args.includes('offline')){
    const r=await check('offline','context-broken','media-3',true,'Без модели');
    assert.match(r.context.reason,/не установлена/);
    assert.equal(r.extraChecks.find(c=>c.group==='context').status,'inconclusive');
    assert.ok(r.changes.some(c=>c.issue.checkId==='behavior.storage'));
    assert.ok(r.publication.media.length);
  }
  if(args.includes('combined')){
    const r=await check('combined','context-broken','media-3',true,'Вместе');
    assert.ok(r.context&&r.publication&&r.context.rows.length&&r.context.rows.every(t=>t.choice)&&r.publication.media.length);
  }
  if(args.includes('av')){
    const r=await check('av','release-3','media-3',false,'Сканирование','local');
    assert.equal(r.scan.status,'clean');
    assert.ok(r.scan.files>=r.archive.paths.length+8);
    assert.equal(r.active,0);
  }
}finally{
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
