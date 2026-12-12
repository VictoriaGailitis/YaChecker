import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir, mkdtemp,rm,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {validatePathSeries} from './path-expectations.ts';

await mkdir('.test-data',{recursive:true});
await mkdir('.test-data/map-ui-exports',{recursive:true});
const live=process.argv.includes('--demo');
const base=await mkdtemp(resolve('.test-data/map-ui-'));
const server=live?null:fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
const origin=server?(await once(server,'message'))[0]:'http://127.0.0.1:4173';
const browser=await chromium.launch(browserOptions());
try{
 const page=await browser.newPage({viewport:{width:1320,height:930}});
 const errors:string[]=[],results=new Map();
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 page.on('response',r=>{if(r.status()>=400)errors.push(String(r.status())+' '+r.url())});
 await page.goto(origin);
 await page.selectOption('#scope','paths');
 assert.match(await page.innerText('#scopeHelp'),/трёх шагов/);
 await page.click('#pathsDemo');
 for(let v=1;v<=5;v++){
   await page.waitForSelector('.versions a:nth-child('+v+')[aria-current=true]',{timeout:96000});
   const id=page.url().split('/').at(-1);
   const r=await (await page.request.get(origin+'/runs/'+id+'/report')).json();
   await writeFile('.test-data/map-ui-exports/paths-'+v+'.json',JSON.stringify(r,null,2)+'\n');
   console.log(v,page.url(),r.durationMs,r.changes.map((c:any)=>c.change+'/'+c.issue.checkId),r.runtime.maps?.map((g:any)=>[g.edges.length,g.limited,g.stops]));
   results.set(String(v),r);
   await page.waitForSelector('#mapPanel');
   if(v===1){
     await page.click('#toRoute');
     assert.ok(await page.isVisible('[data-path="settings/sound"][aria-pressed=true]'));
   }
   if(v===2){
     await page.click('[data-device=mobile]');
     const button=page.locator('[data-path="settings/sound"]');
     if(await button.count()){
       await button.click();
       await page.click('.compare summary');
       await page.waitForFunction(()=>Array.from(document.querySelectorAll<HTMLImageElement>('.compare img')).every(img=>img.naturalWidth>0));
     }
   }
   for(const width of [1320,360]){
     await page.setViewportSize({width,height:930});
     assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'overflow '+width);
     if(v===1||v===2||v===3)await page.screenshot({path:'.test-data/paths-'+v+'-'+width+'.png',fullPage:true});
   }
   await page.setViewportSize({width:1320,height:930});
   if(v<5)await page.click('#next');
 }
 validatePathSeries(results);
 assert.deepEqual(errors,[]);
 console.log('Paths UI OK');
}finally{
 await browser.close();
 if(server){const done=once(server,'exit');server.kill();await done}
 await rm(base,{force:true,recursive:true,maxRetries:3});
}
