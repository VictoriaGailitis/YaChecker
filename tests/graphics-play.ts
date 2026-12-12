import '../src/env.ts';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {browserOptions} from '../src/browser.ts';
import {installGraphicsProbe,takeSample} from '../src/graphics-probe.ts';
import {evaluateGraphics} from '../src/graphics.ts';

const options=browserOptions();
const browser=await chromium.launch(options);
try{
  for(const name of ['canvas-good','webgl-good']){
    const zip=await JSZip.loadAsync(await readFile('qa/builds/'+name+'.zip'));
    const page=await browser.newPage({viewport:{width:375,height:720},hasTouch:true,serviceWorkers:'block'});
    page.setDefaultTimeout(8000);
    await page.addInitScript(installGraphicsProbe);
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.hostname!=='game.invalid')return route.abort();
      const file=url.pathname.slice(1)||'index.html';
      if(file==='sdk.js')return route.fulfill({path:'qa/adapter/sdk.js',contentType:'text/javascript'});
      const f=zip.file(file);
      if(!f)return route.fulfill({status:404});
      return route.fulfill({body:await f.async('nodebuffer'),contentType:file.endsWith('.svg')?'image/svg+xml':file.endsWith('.js')?'text/javascript':'text/html'});
    });
    await page.goto('http://game.invalid/');
    await page.waitForFunction('typeof paint === "object" && !!paint');
    await page.touchscreen.tap(187,504);
    await page.waitForFunction('active>=0');
    const i=Number(await page.evaluate('active'));
    await page.touchscreen.tap(187.5+(i%3-1)*165*375/540,360+(Math.floor(i/3)-1)*155*375/540);
    await page.waitForFunction('score===1');
    await page.touchscreen.tap(187,570);
    assert.equal(await page.evaluate('paused'),true);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate('paused'),false);
    await page.waitForFunction('screen==="end"',undefined,{timeout:10000});
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate('score===0&&lives===3&&record===1'),true);
    await page.reload();
    await page.waitForFunction('typeof paint === "object" && !!paint');
    assert.equal(await page.evaluate('record'),1);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(name,'touch, pause, game over, restart and persisted high score OK');
  }
}finally{await browser.close()}

const disabled=await chromium.launch({...options,args:[...options.args,'--disable-webgl']});
try{
  const p=await disabled.newPage();
  await p.addInitScript(installGraphicsProbe);
  await p.goto('data:text/html,<canvas id="test"></canvas><script>document.querySelector("canvas").getContext("webgl")</script>');
  const first=await p.evaluate(takeSample);
  const result=evaluateGraphics('desktop',first.surfaces,(await p.evaluate(takeSample)).surfaces);
  assert.ok(result.issues.some(i=>i.checkId==='webgl.init'&&i.review));
  await p.evaluate(()=>document.querySelector('canvas')!.getContext('2d')?.fillRect(1,1,8,8));
  const fallback=await p.evaluate(takeSample);
  assert.equal(evaluateGraphics('desktop',fallback.surfaces,fallback.surfaces).issues.length,0);
  console.log('WebGL disabled and fallback to Canvas 2D OK');
}finally{await disabled.close()}
