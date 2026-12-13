import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,symlinkSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import core from '../editor/core.cjs';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import JSZip from 'jszip';
import api from '../editor/api.cjs';
const read=name=>core.readReport('reports/'+name+'.json','qa/game').cards;

test('Diagnostics use only current locations, with reviews separated',()=>{
  assert.deepEqual(read('v2').filter(c=>c.pos).map(c=>c.pos.line),[138,135]);
  assert.equal(read('v3').filter(c=>c.pos).length,0);
  assert.equal(read('v4').filter(c=>c.active).length,0);
  assert.equal(read('v5')[0].change,'returned');
  assert.deepEqual(read('audit1').filter(c=>c.pos).map(c=>c.review),[false,true]);
  assert.match(core.prompt(read('paths-2')[0]),/Помощь → Правила/);
  assert.throws(()=>core.prompt(read('v3')[1]));
  assert.match(core.prompt(read('behavior-broken')[0]),/гипотезу/);
});
test('Editor follows source maps only inside the chosen directory',()=>{
  mkdirSync('.test-data',{recursive:true});
  const dir=mkdtempSync(resolve('.test-data/code-'));
  try{
    const root=join(dir,'game');
    mkdirSync(join(root,'src'),{recursive:true});
    writeFileSync(join(root,'src','level.ts'),'');
    writeFileSync(join(dir,'secret.js'),'');
    symlinkSync(dir,join(root,'outside'),'junction');
    for(const target of ['../secret.js','/../secret.js','//src/level.ts','C:/x.js','file:///x.js','outside/secret.js','src\\level.ts'])
      assert.equal(core.locate(root,target+':6:1'),undefined);
    const mapped=core.readReport('reports/behavior-map.json',root).cards[0];
    assert.equal(mapped.pos.relative,'src/level.ts');
    assert.equal(mapped.pos.line,6);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test('Build selection, file hashes, and exclusion of private paths',async()=>{
  mkdirSync('.test-data',{recursive:true});
  const workspace=mkdtempSync(resolve('.test-data/editor-publish-'));
  try{
    const root=join(workspace,'build');
    mkdirSync(join(root,'node_modules'),{recursive:true});
    for(const name of ['index.html','app.js','.env','.vscode','private.key','credentials.json','node_modules/code.js'])
      writeFileSync(join(root,name),'first');
    await assert.rejects(api.inventory(root,workspace));
    const plan=await api.inventory(workspace,root);
    assert.deepEqual(plan.files.map(f=>f.rel),['app.js','index.html']);
    const game=await api.snapshot(plan,true);
    const zip=await JSZip.loadAsync(game.bytes,{checkCRC32:true});
    assert.deepEqual(Object.keys(zip.files),['app.js','index.html']);
    assert.equal(game.sha256,(await api.snapshot(plan,true)).sha256);
    writeFileSync(join(root,'app.js'),'other');
    assert.notEqual(game.sourceHash,(await api.snapshot(plan)).sourceHash);
    writeFileSync(join(root,'extra.js'),'other');
    await assert.rejects(api.snapshot(plan,true),/изменился/);
    symlinkSync(workspace,join(root,'outside'),'junction');
    await assert.rejects(api.inventory(workspace,root),/ссылку/);
    await assert.rejects(api.inventory(workspace,join(root,'outside')),/ссылок/);
  }finally{rmSync(workspace,{recursive:true,force:true})}
});

test('Local API validates request, stages, report identity and frame',async()=>{
  const game=await api.snapshot(await api.inventory(resolve('qa'),resolve('qa/game')),true);
  const r=JSON.parse(readFileSync('reports/v1.json','utf8'));
  Object.assign(r,{runId:randomUUID(),sha256:game.sha256,profile:'local',scope:'menu',projectId:'Медоеды'});
  const png=Buffer.from('89504e470d0a1a0a','hex');
  let polls=0,received;
  const server=createServer(async(req,res)=>{
    if(req.method==='POST'&&req.url==='/runs'){
      const chunks=[];
      for await(const b of req)chunks.push(b);
      received=await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']}}).formData();
      res.writeHead(202);res.end(JSON.stringify({runId:r.runId}));return;
    }
    if(req.url==='/runs/'+r.runId){
      const row=polls++?{state:'finished',stage:'done',report:r}:{state:'running',stage:'scan'};
      res.end(JSON.stringify(row));return;
    }
    if(req.url==='/runs/'+r.runId+'/screenshot'){res.writeHead(200,{'Content-Type':'image/png'});res.end(png);return}
    res.writeHead(302,{location:'/runs'});res.end();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const client=api.localApi(server.address().port);
    const job=await client.submit(game,r.projectId,r.scope);
    assert.equal(received.get('projectId'),r.projectId);
    assert.equal(received.get('profile'),'local');
    assert.deepEqual(Buffer.from(await received.get('file').arrayBuffer()),game.bytes);
    const steps=[];
    const result=await client.report(job,m=>steps.push(m));
    assert.deepEqual(steps,['Сканирование ClamAV','Загрузка отчёта']);
    assert.equal(core.parseReport(result,'qa/game').runId,r.runId);
    await assert.rejects(client.report({...job,sha256:'wrong'}),/не совпадает/);
    await assert.rejects(client.frame(job.runId,'../runs'));
    await assert.rejects(client.frame(job.runId,'mobile'),/302/);
    assert.deepEqual(await client.frame(job.runId,'screenshot'),png);
  }finally{server.close()}
});

test('Multi-card prompts and frame references',()=>{
  const active=read('v2').filter(c=>c.active);
  const prompt=core.combined(active);
  assert.match(prompt,/js.uncaught/);assert.match(prompt,/js.unhandled_rejection/);
  assert.throws(()=>core.combined(read('v4')));
  const map=core.frames(JSON.parse(readFileSync('reports/paths-2.json','utf8')));
  assert.ok(map.some(f=>f.name==='route-d4'));
  const explore=core.frames(JSON.parse(readFileSync('reports/explore-broken.json','utf8')));
  assert.ok(explore.some(f=>f.name==='frame-d1'));
});
