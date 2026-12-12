// Smoke test for OUR generated games only. Never use this as the ZIP intake for users.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const JSZip=require('jszip'), {chromium}=require('playwright');
const base=dirname(fileURLToPath(import.meta.url));
const read=name=>readFile(join(base,name));
const expected=JSON.parse(await read('expected.json'));
const hashes=JSON.parse(await read('hashes.json'));
const adapter=await read('adapter/sdk.js');
const sampleDir=join(base,'samples');
await mkdir(sampleDir,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.argv.includes('--chrome')?{channel:'chrome'}:{})});
console.log('Playwright',require('playwright/package.json').version,'browser',browser.version());
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',svg:'image/svg+xml'};
const server=createServer((req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';
  const file=path==='sdk.js'?adapter:files.get(path);
  res.writeHead(file?200:404,{'Content-Type':mime[path.split('.').pop()]||'text/plain','Cache-Control':'no-store'});
  res.end(file||'missing');
});
let files;
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
async function inspect(name){
  const bytes=await read('builds/'+name+'.zip');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hashes[name], 'Only generated fixtures are allowed');
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
  files=new Map();
  for(const [path,entry] of Object.entries(zip.files))files.set(path,await entry.async('nodebuffer'));
  const paths=[...files.keys()], badNames=paths.filter(p=>/ |\p{Script=Cyrillic}/u.test(p));
  const hasIndex=files.has('index.html');
  const archive={paths,hasIndex,badNames,bytes:[...files.values()].reduce((s,f)=>s+f.length,0)};
  const events=[];
  const output={schemaVersion:1,projectId:'medoedy',runId:name,profile:expected.profile,scope:'menu',archive,
    runtime:{executionState:hasIndex?'completed':'skipped',events},fixtureSample:true};
  let status=hasIndex&&!badNames.length?'P':'F';
  if(!hasIndex){
    output.runtime.reason='missing_root_index';
    status+='UUU';
  }else{
    const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:960,height:660}});
    try {
      await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      await ctx.routeWebSocket('**/*',ws=>ws.close());
      const page=await ctx.newPage();
      page.setDefaultTimeout(3500);
      const before=performance.now();
      const record=event=>events.push({...event,atMs:Math.round(performance.now()-before)});
      page.on('response',r=>record({type:'http',url:r.url().replace(origin,''),status:r.status()}));
      page.on('requestfailed',r=>record({type:'transport',url:r.url().replace(origin,''),reason:r.failure()?.errorText}));
      page.on('console',m=>{
        if(m.text().startsWith('[fixture-adapter] '))record({type:'sdk',phase:m.text().split(' ').at(-1)});
        if(m.type()==='error')record({type:'console',message:m.text().replaceAll(origin,'')});
      });
      page.on('pageerror',e=>record({type:'exception',message:e.message,stack:e.stack?.replaceAll(origin,'')}));
      await page.addInitScript(()=>{
        window.rejections=[];
        addEventListener('unhandledrejection',event=>window.rejections.push({type:'rejection',message:event.reason.message,stack:event.reason.stack,atMs:Math.round(performance.now())}));
      });
      await page.goto(origin+'/');
      await page.waitForTimeout(450);
      for(const ev of await page.evaluate(()=>window.rejections))events.push({...ev,stack:ev.stack?.replaceAll(origin,'')});
      const errors=events.filter(e=>e.type==='exception');
      const rejected=events.filter(e=>e.type==='rejection');
      const phases=events.filter(e=>e.type==='sdk').map(e=>e.phase);
      const failed=events.filter(e=>e.type==='http'&&e.status>=400);
      assert.equal(events.some(e=>e.type==='transport'),false,name);
      assert.deepEqual(phases,['07-no-ready','v2'].includes(name)?['loaded','init','resolved']:['loaded','init','resolved','ready'],name);
      assert.deepEqual(failed.map(e=>[e.url,e.status]),['08-case','v1','v5'].includes(name)?[['/assets/hero.svg',404]]:name==='03-missing'?[['/assets/Hero.svg',404]]:[],name);
      const early=errors.some(e=>e.message.includes('YaGames is not defined'));
      if(early)assert.ok(events.indexOf(errors[0])<events.findIndex(e=>e.type==='sdk'),name);
      const throws=errors.filter(e=>!rejected.some(r=>r.message===e.message));
      assert.deepEqual(throws.map(e=>e.message),name==='05-sdk-order'?['YaGames is not defined']:name==='10-duplicates'?Array(3).fill('Score data missing'):['04-throw','v1','v2'].includes(name)?['Score data missing']:[],name);
      assert.deepEqual(rejected.map(e=>e.message),['06-promise','v2'].includes(name)?['Hints unavailable']:[],name);
      if(name==='11-handled')assert.ok(events.some(e=>e.type==='console'&&e.message==='Handled fallback'));
      status+=(failed.length?'F':'P')+(errors.length||rejected.length?'F':'P')+(early?'F':phases.includes('ready')?'P':'U');
      output.runtime.windowMs=450;
      output.runtime.menuVisible=await page.locator('#start').isVisible();
      assert.ok(output.runtime.menuVisible,name);
      if(name==='01-good'||name==='12-after-click'){
        // Keep the startup snapshot independent of the extra gameplay test.
        output.runtime.events=events.slice();
        if(name==='01-good'){
          await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
          await page.clock.pauseAt(new Date('2026-01-01T00:00:02Z'));
        }
        await page.locator('#start').click();
        if(name==='12-after-click'){
          await page.waitForTimeout(100);
          assert.ok(events.some(e=>e.type==='exception'&&e.message==='Level unavailable'));
        }else{
          const up = page.locator('.hole.up');
          const value = id => page.locator('#'+id).textContent();
          assert.equal(await page.locator('.hole').count(),9);
          assert.equal(await value('best'),'0');
          await page.locator('#pause').click();
          await page.clock.runFor(4000);
          assert.equal(await value('pause'),'Продолжить');
          assert.equal(await up.isVisible(),false);
          await page.keyboard.press('Escape');
          assert.equal(await up.isVisible(),true);
          let previous;
          // Beyond both the old ten-point cap and a 30-second timed game.
          for(let i=1;i<=65;i++){
            assert.equal(await up.count(),1);
            const key=await up.getAttribute('data-key');
            assert.notEqual(key,previous);
            previous=key;
            await page.clock.runFor(320);
            if(i===1){
              await page.locator('.hole:not(.up)').first().click();
              assert.equal(await value('score'),'0');
              await up.click();
            }else await page.keyboard.press(key);
            await page.keyboard.press(key);
            assert.equal(await value('score'),String(i));
            assert.equal(await value('high'),String(i));
            await page.clock.runFor(180);
          }
          assert.equal(await page.locator('#lives').getAttribute('aria-label'),'Осталось жизней 3');
          await page.clock.runFor(500);
          assert.equal(await page.locator('#lives').getAttribute('aria-label'),'Осталось жизней 2');
          await page.clock.runFor(1800);
          assert.equal(await value('prompt'),'Новый рекорд! 65');
          await page.locator('#start').click();
          assert.equal(await value('score'),'0');
          assert.equal(await value('high'),'65');
          await page.clock.runFor(5500);
          assert.equal(await value('prompt'),'Игра окончена. Счёт — 0');
          await page.reload();
          assert.equal(await value('best'),'65');
          assert.ok(!events.some(e=>e.type==='exception'));
        }
      }
    } finally {await ctx.close()}
  }
  assert.equal(status,expected.tests[name][0],name);
  if(/^v\d+$/.test(name))await writeFile(join(sampleDir,name+'.json'),JSON.stringify(output,null,2)+'\n');
  console.log(name,status);
}
try {
  for(const name of Object.keys(expected.tests))await inspect(name);
  console.log('OK: generated games only. Not validator accuracy.');
}finally{await browser.close();server.close()}
