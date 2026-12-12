import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir, mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

await mkdir('.test-data',{recursive:true});
const live=process.argv.includes('--demo');
const base=await mkdtemp(resolve('.test-data/study-ui-'));
const server=live?null:fork('src/server.ts',[],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
const origin=server?(await once(server,'message'))[0]:'http://127.0.0.1:4173';
const browser=await chromium.launch(browserOptions());
try{
 const page=await browser.newPage({viewport:{width:1320,height:930}});
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('response',r=>{if(r.status()>=400)errors.push(String(r.status())+' '+r.url())});
 await page.goto(origin);
 await page.selectOption('#profile','yandex-dev');
 await page.selectOption('#scope','behavior');
 assert.match(await page.innerText('#notice'),/Яндекса/);
 await page.click('#behaviorDemo');
 await page.waitForSelector('.study',{timeout:95000});
 console.log('before',page.url());
 assert.equal(await page.locator('.issue').count(),6);
 assert.match(await page.innerText('#detail'),/boot.js#main/);
 await page.click('.study summary');
 await page.waitForFunction(()=>document.querySelector<HTMLImageElement>('.study img')?.naturalWidth===720);
 for(const width of [1320,360]){
   await page.setViewportSize({width,height:930});
   assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'overflow '+width);
   await page.screenshot({path:'.test-data/behavior-'+width+'.png',fullPage:true});
 }
 await page.setViewportSize({width:1320,height:930});
 await page.click('#next');
 await page.waitForSelector('.versions a:nth-child(2)[aria-current=true]',{timeout:95000});
 console.log('after',page.url());
 assert.equal(await page.locator('.issue:has-text("Признак исчез")').count(),6);
 assert.match(await page.innerText('.study'),/Без изменений/);
 await page.screenshot({path:'.test-data/behavior-after.png',fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('Behavior UI OK');
}finally{
 await browser.close();
 if(server){const done=once(server,'exit');server.kill();await done}
 await rm(base,{force:true,recursive:true,maxRetries:3});
}
