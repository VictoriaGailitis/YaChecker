import '../../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../../src/browser.ts';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import Tesseract from 'tesseract.js';
const require=createRequire(import.meta.url);
const base=new URL('./',import.meta.url);
const out=resolve('.test-data/rewards');
await mkdir(out,{recursive:true});
const cases=JSON.parse(await readFile(new URL('cases.json',base),'utf8'));
const art=async file=>'data:image/svg+xml;base64,'+(await readFile('qa/game/assets/'+file+'.svg')).toString('base64');
const bg=await art('meadow'),hero=await art('Hero');
const browser=await chromium.launch(browserOptions());
const frames=[];
try{
  const page=await browser.newPage({viewport:{width:640,height:352}});
  await page.setContent(`<!doctype html><meta charset="utf-8">
  <style>body{margin:0;background:#a6d462 url("${bg}") center/cover;height:100vh;display:grid;place-items:center}
  main{display:flex;gap:12px;align-items:center;width:540px;background:#fff8df;border:5px solid #492d25;border-radius:28px;padding:18px;box-shadow:0 6px #492d25}
  img{width:116px}p{color:#251b2c;font:700 25px/1.3 Arial;width:408px;margin:0}</style>
  <main><img src="${hero}" alt=""><p></p></main>`);
  for(const [id,,text] of cases){
    await page.locator('p').evaluate((p,value)=>p.textContent=value,text);
    const image=await page.screenshot({path:out+'/'+id+'.png'});
    frames.push({id,hash:createHash('sha256').update(image).digest('hex')});
  }
}finally{await browser.close()}
const pack=require('@tesseract.js-data/rus');
const langPath=resolve(pack.langPath,'..','4.0.0_best_int');
const worker=await Tesseract.createWorker('rus',Tesseract.OEM.LSTM_ONLY,{langPath,cacheMethod:'none'});
try{
  for(const f of frames){
    const start=performance.now();
    const {data}=await worker.recognize(out+'/'+f.id+'.png');
    f.ocrMs=Math.round(performance.now()-start);
    f.text=data.text.trim().replace(/\s+/g,' ');
    console.log(f.id,f.text);
  }
}finally{await worker.terminate()}
await writeFile(out+'/frames.json',JSON.stringify(frames,null,2));
await writeFile(new URL('example.png',base),await readFile(out+'/eval01.png'));
