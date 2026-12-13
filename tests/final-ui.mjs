import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
await mkdir('.test-data',{recursive:true});
const base=await mkdtemp(resolve('.test-data/final-ui-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
let browser;
try{
  const [url]=await Promise.race([once(server,'message'),once(server,'exit').then(()=>{throw Error('server exit')})]);
  browser=await chromium.launch(browserOptions());
  const page=await browser.newPage({viewport:{width:1340,height:975},locale:'ru-RU'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()])});
  async function layout(){
    for(const width of [360,1340]){
      await page.setViewportSize({width,height:975});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+page.url()+' '+width);
    }
  }
  await page.goto(url);
  await page.waitForSelector('#puzzleDemo');
  assert.equal(await page.inputValue('#observationMs'),'5000');
  assert.deepEqual(await page.locator('#observationMs option').evaluateAll(rows=>rows.map(row=>row.value)),['3000','5000','10000']);
  assert.equal(await page.isDisabled('#aiContext'),true);
  assert.equal(await page.isDisabled('#contextDemo'),true);
  await layout();
  await page.screenshot({path:'docs/final-start.png',fullPage:true});
  await page.click('a[href="/coverage.html"]');
  await page.waitForSelector('#rows tr');
  await layout();
  await page.screenshot({path:'docs/coverage.png'});
  await page.fill('#search','1.21');
  assert.match(await page.innerText('#rows'),/1\.21/);
  await page.click('#home');
  await page.click('#puzzleDemo');
  let last=null;
  for(const [i,active] of [0,2,2,0,1].entries()){
    await page.waitForSelector('.versions a:nth-child('+(i+1)+')[aria-current=true]',{timeout:90000});
    const run=page.url().split('/').at(-1);
    const r=await (await page.request.get(url+'/runs/'+run+'/report')).json();
    assert.equal(r.filename??r.fileName,'trail-'+(i+1)+'.zip');
    assert.equal(r.active,active);
    assert.equal(r.previousRunId,last);
    last=run;
    if(i<4)await page.click('#next');
    else assert.ok(r.changes.some(c=>c.change==='returned'));
  }
  await page.click('#new');
  await page.selectOption('#profile','fixture-adapter');
  await page.selectOption('#observationMs','3000');
  await page.fill('#project','Цепочки');
  const fixture=new JSZip().file('index.html','<title>Test</title><script src="/sdk.js"></script><script type="module" src="./app.js"></script>')
    .file('app.js','import {start} from "./lib.js"; if(document.body) start()')
    .file('lib.js','export function start(){localStorage.setItem("score","0")}');
  await page.setInputFiles('#file',{name:'modules.zip',mimeType:'application/zip',buffer:await fixture.generateAsync({type:'nodebuffer'})});
  await page.click('#run');
  await page.waitForSelector('#callGraphPanel',{timeout:70000});
  const report=await (await page.request.get(url+'/runs/'+page.url().split('/').at(-1)+'/report')).json();
  assert.equal(report.runtime.windowMs,3000);
  assert.equal(report.observationMs,3000);
  await page.click('#callGraphPanel summary');
  assert.match(await page.innerText('#callGraphPanel'),/localStorage/);
  await layout();
  await page.locator('#callGraphPanel').screenshot({path:'docs/call-graph.png'});
  await page.click('.heading a.primary');
  await page.waitForSelector('#drop');
  assert.equal(await page.inputValue('#observationMs'),'3000');
  assert.equal(await page.inputValue('#project'),'Цепочки');
  assert.deepEqual(errors,[]);
  console.log('UI OK · matrix, puzzle v1–5, JS routes');
}finally{
  await browser?.close();
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
