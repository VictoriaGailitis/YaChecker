import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const dir=resolve('.test-data/film');
await mkdir(dir,{recursive:true});
const base=await mkdtemp(resolve('.test-data/record-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
let browser;
try{
  const [url]=await once(server,'message');
  browser=await chromium.launch(browserOptions());
  const page=await browser.newPage({viewport:{width:1344,height:712},locale:'ru-RU',permissions:['clipboard-read','clipboard-write']});
  page.setDefaultTimeout(50000);
  const frames={};let chapter=0,count=0;
  function scene(n){chapter=n;frames[n]=[];console.log('Scene',n)}
  const frame=async(weight=1)=>{
    const file='screen-'+(++count)+'.png';
    await page.screenshot({path:join(dir,file)});
    frames[chapter].push([file,weight]);
  };
  async function scroll(y){
    const old=await page.evaluate(()=>scrollY);
    for(let i=1;i<=10;i++){
      await page.evaluate(n=>window.scrollTo(0,n),old+(y-old)*(.5-.5*Math.cos(Math.PI*i/10)));
      await frame(.1);
    }
  }
  const top=async(sel,offset=22)=>scroll(await page.locator(sel).first().evaluate(el=>el.getBoundingClientRect().top+scrollY)-offset);
  const point=async(sel,weight=1)=>{
    const target=page.locator(sel).first();
    await target.scrollIntoViewIfNeeded();
    await target.hover();
    const b=await target.boundingBox();
    await page.evaluate(({x,y})=>{
      document.querySelector('#film-pointer')?.remove();
      const node=document.createElement('div');node.id='film-pointer';
      node.style.cssText='position:fixed;pointer-events:none;z-index:99999;left:'+x+'px;top:'+y+'px;width:36px;height:36px;transform:translate(-50%,-50%);border-radius:50%;background:#7540ff2e;border:2px solid #6f44f6cc;box-shadow:0 0 0 3px #fffe';
      node.innerHTML='<svg width="20" height="26" style="margin:14px" viewBox="0 0 20 26"><path d="M2 2L18 15L11 16L15 23L11 25L7 17L2 22Z" fill="#281f45" stroke="white" stroke-width="1.5"/></svg>';
      document.body.append(node);
    },{x:b.x+b.width*.65,y:b.y+b.height*.6});
    await frame(weight);
    await page.evaluate(()=>document.querySelector('#film-pointer')?.remove());
  };
  async function act(sel,w=.45){
    await point(sel,w);await page.locator(sel).first().click();
  }
  const load=async v=>{
    if(v>1){
      await scroll(0);
      await act('.heading a.primary');
      await page.waitForSelector('#file',{state:'attached'});
    }
    await page.setInputFiles('#file','qa/builds/v'+v+'.zip');
    await page.waitForTimeout(100);
    await top('#drop',100);
    await frame(2);
    await act('#run',.8);
    await page.waitForSelector('.loading, .versions');
    for(let i=0;i<15&&await page.locator('.loading').count();i++){
      await frame(.085);
      await page.waitForTimeout(32);
    }
    await page.waitForSelector('.versions a:nth-child('+v+')[aria-current=true]');
    const report=await (await page.request.get(url+'/runs/'+page.url().split('/').at(-1)+'/report')).json();
    assert.equal(report.active,[2,2,1,0,1][v-1]);
    await page.evaluate(()=>scrollTo(0,0));await frame(2.6);
  };
  const pitch=async n=>{
    await page.goto(pathToFileURL(resolve('docs/pitch.html')).href+'#'+n);
    await page.waitForTimeout(250);await frame();
  };
  scene(1);await pitch(1);
  scene(2);await page.goto(url);await page.waitForSelector('#project');await frame(2);
  await act('#project');
  for(const t of ['Ме','Медо','Медоед','Медоеды!']){await page.fill('#project',t);await frame(.15)}
  await page.selectOption('#profile','fixture-adapter');await frame(2);
  scene(3);await load(1);
  scene(4);await frame(2);await point('.group[data-group="resources"]',1.1);
  await top('.panel.report');await frame(5);
  assert.match(await page.innerText('#detail'),/404/);
  scene(5);await act('.issue:has-text("renderScore")',1);await frame(6);
  await top('.panel.report');await point('#copy',1.5);
  scene(6);await scroll(0);
  const dl=page.waitForEvent('download');await act('.heading a[download]',2);
  await (await dl).saveAs(join(dir,'report-v1.json'));await frame(1);
  assert.equal(JSON.parse(await readFile(join(dir,'report-v1.json'),'utf8')).active,2);
  scene(9);await load(2);
  scene(10);await frame(2);await top('.panel.report');await act('.issue:has-text("Исправлена")',1);await frame(5);
  assert.match(await page.innerText('.proof'),/HTTP 200/);
  scene(11);await act('.issue:has-text("Осталась")',.7);await frame(3);
  await act('.issue:has-text("Новая")',.7);await frame(4);
  scene(13);await load(3);
  scene(14);await top('.panel.report');await frame(3);
  await act('.issue:has-text("Не перепроверено")',.7);await frame(4);
  scene(15);await load(4);
  scene(16);await frame(2);await top('.panel.report');await frame(2);
  await act('.issue:has-text("loadHints")');await frame(3);
  scene(17);await load(5);
  scene(18);await top('.panel.report');await frame(4);
  assert.match(await page.innerText('#issues'),/Вернулась/);
  await scroll(0);await act('#past');await page.waitForSelector('.historyRow');await frame(4);
  scene(19);await pitch(3);
  scene(20);await pitch(5);
  scene(21);await pitch(6);
  scene(22);await page.goto(url+'/coverage.html');await page.waitForSelector('#rows tr');await frame(3.5);
  await page.fill('#search','1.21');await frame(2);
  scene(23);await pitch(8);
  await writeFile(join(dir,'capture.json'),JSON.stringify(frames));
  console.log('Captured',count);
}finally{
  await browser?.close();
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
