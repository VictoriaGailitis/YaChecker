import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir=resolve('.test-data/film');
await mkdir(dir,{recursive:true});
const base=await mkdtemp(resolve('.test-data/record-'));
const server=fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
let browser;
try{
  const [url]=await once(server,'message');
  browser=await chromium.launch(browserOptions());
  const size={width:1440,height:810};
  const page=await browser.newPage({viewport:size,recordVideo:{dir,size},locale:'ru-RU',permissions:['clipboard-read','clipboard-write']});
  const video=page.video();
  const times={};
  const start=performance.now();
  const mark=k=>{times[k]=Math.round(performance.now()-start);console.log(k,times[k])};
  const wait=ms=>page.waitForTimeout(ms);
  await page.addInitScript(()=>{
    let cursor;
    window.addEventListener('mousemove',e=>{
      if(!cursor?.isConnected){
        cursor=document.createElement('div');
        cursor.style.cssText='position:fixed;pointer-events:none;z-index:99999;width:36px;height:36px;border-radius:50%;background:#ffcc0038;border:1px solid #ffbf0099;transform:translate(-50%,-50%)';
        cursor.innerHTML='<svg width="20" height="26" style="margin:15px" viewBox="0 0 20 26"><path d="M2 2L18 15L11 16L15 23L11 25L7 17L2 22Z" fill="#141516" stroke="white" stroke-width="1.5"/></svg>';
        document.body.append(cursor);
      }
      cursor.style.left=e.clientX+'px';cursor.style.top=e.clientY+'px';
    },true);
    window.addEventListener('mousedown',()=>cursor?.animate([{background:'#fc3f1d88',scale:'.82'},{background:'#ffcc0038',scale:'1'}],{duration:420}),true);
  });
  let x=1040,y=585;
  async function move(a,b,ms=670){
    await page.evaluate(async ({x,y,a,b,ms})=>{
      const start=performance.now();
      await new Promise(done=>requestAnimationFrame(function step(now){
        const t=.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,(now-start)/ms)));
        window.dispatchEvent(new MouseEvent('mousemove',{clientX:x+(a-x)*t,clientY:y+(b-y)*t+Math.sin(Math.PI*t)*19}));
        if(t<1)requestAnimationFrame(step);else done();
      }));
    },{x,y,a,b,ms});
    await page.mouse.move(a,b);x=a;y=b;
  }
  async function scroll(to){
    await page.evaluate(async to=>{
      const old=scrollY,start=performance.now();
      const dy=Math.min(Math.max(to,0),document.documentElement.scrollHeight-innerHeight)-old;
      if(Math.abs(dy)<3)return;
      await new Promise(done=>requestAnimationFrame(function step(now){
        const t=Math.max(0,Math.min(1,(now-start)/850));
        window.scrollTo(0,old+dy*(.5-.5*Math.cos(Math.PI*t)));
        if(t<1)requestAnimationFrame(step);else done();
      }));
    },to);
  }
  const at=s=>page.locator(s).first();
  const top=async(s,offset=32)=>scroll(await at(s).evaluate(el=>el.getBoundingClientRect().top+scrollY)-offset);
  const point=async(s,pause=500,pos=.74)=>{
    const target=at(s);await target.waitFor();
    let b=await target.boundingBox();
    if(b.y<5||b.y+b.height>807){await top(s,220);b=await target.boundingBox()}
    await move(b.x+b.width*pos,b.y+b.height*.55);
    await wait(pause);
  };
  const click=async(s,pause=450)=>{await point(s,330,.55);await page.mouse.click(x,y,{delay:95});await wait(pause)};
  async function load(v){
    mark('upload'+v);
    if(v>1){
      await scroll(0);await click('.heading a.primary');
      await page.waitForSelector('#file',{state:'attached'});
    }
    await point('#drop',520,.83);
    const chooser=page.waitForEvent('filechooser');
    await page.mouse.click(x,y,{delay:100});
    await (await chooser).setFiles('qa/builds/v'+v+'.zip');
    await wait(850);
    await point('#filename',670);
    await click('#run',120);
    await page.waitForSelector('.loading, .versions');
    await move(1020,530,940);
    await page.waitForSelector('.versions a:nth-child('+v+')[aria-current=true]',{timeout:65000});
    const report=await (await page.request.get(url+'/runs/'+page.url().split('/').at(-1)+'/report')).json();
    await writeFile(join(dir,'v'+v+'.json'),JSON.stringify(report,null,2));
    assert.equal(report.active,[2,2,1,0,1][v-1]);
    mark('report'+v);await wait(1800);
  }
  await page.goto(url);await page.waitForSelector('#project');mark('home');
  await wait(1200);await click('#project');
  await page.keyboard.type('Медоеды!',{delay:185});
  await point('#profile',500);await page.selectOption('#profile','fixture-adapter');await wait(1000);
  await point('#observationMs',650);
  await load(1);
  await point('.group[data-group="resources"]',1000);
  await top('.panel.report');await point('#detail pre',2700,.84);
  assert.match(await page.innerText('#detail'),/404/);
  await point('#detail .cause, #detail h3:has-text("Как исправить")',1750,.1);
  mark('throw');await click('.issue:has-text("renderScore")',1800);
  await point('#detail pre',1700,.83);
  await click('#copy',1700);
  await top('summary:has-text("Журнал событий")',120);
  await click('summary:has-text("Журнал событий")',2700);
  await click('summary:has-text("Журнал событий")');
  await scroll(0);mark('json');
  const dl=page.waitForEvent('download');await click('.heading a[download]',1000);
  await (await dl).saveAs(join(dir,'report-v1.json'));
  assert.equal(JSON.parse(await readFile(join(dir,'report-v1.json'),'utf8')).active,2);
  await wait(650);
  await load(2);
  await top('.panel.report');
  await click('.issue:has-text("Исправлена")',1400);
  assert.match(await page.innerText('.proof'),/HTTP 200/);
  await point('.proof',2300,.82);
  mark('new');await click('.issue:has-text("Осталась")',2600);
  await click('.issue:has-text("Новая")',2200);await point('#detail pre',1800);
  await load(3);await top('.panel.report');await point('#detail pre',1700);
  await click('.issue:has-text("Не перепроверено")',2200);await point('.proof',1850);
  await load(4);await point('.group[data-group="sdk"]',1300);
  await top('.panel.report');await click('.issue:has-text("loadHints")',1300);await point('.proof',1700);
  await top('summary:has-text("Снимок игры")',54);await click('summary:has-text("Снимок игры")');
  await top('summary:has-text("Снимок игры")',54);await wait(2600);
  await click('summary:has-text("Снимок игры")');
  await load(5);await top('.panel.report');await point('.issue:has-text("Вернулась")',1800);
  assert.match(await page.innerText('#issues'),/Вернулась/);
  await point('#detail pre',1400);await scroll(0);mark('history');
  await click('#past');await page.waitForSelector('.historyRow');await wait(1300);
  await point('.historyRow:has-text("v4.zip")',1400,.36);
  await point('.historyRow:has-text("v5.zip")',1800,.36);
  mark('end');
  await page.close();
  await video.saveAs(join(dir,'web.webm'));
  await writeFile(join(dir,'web.json'),JSON.stringify(times,null,2));
}finally{
  await browser?.close();
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
