import {existsSync,readFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]||'.');
for(const file of ['README.md','docs/demo.md','docs/setup.md','docs/status.md','docs/acceptance.md','docs/analysis-v2.md','docs/publication.md','docs/coverage.md','docs/exploration-v2.md','docs/rule-engine.md','infra/README.md','START-HERE.html']){
  const p=join(root,file),src=readFileSync(p,'utf8');
  for(const m of src.matchAll(file.endsWith('html')?/(?:src|href)="([^"]+)"/g:/\]\(([^)]+)\)/g)){
    if(!m[1].startsWith('http')&&!m[1].startsWith('#'))assert.ok(existsSync(resolve(dirname(p),m[1].split('#')[0])),file+' -> '+m[1]);
  }
}
console.log('Links OK');
if(process.argv.includes('--files-only'))process.exit();
const browser=await chromium.launch({channel:process.env.GAMECHECK_VIDEO_BROWSER||'chrome',headless:true,chromiumSandbox:true});
try{
  const page=await browser.newPage({viewport:{width:1340,height:930}});
  const warnings=[];
  page.on('pageerror',e=>warnings.push(e.message));
  await page.goto(pathToFileURL(join(root,'START-HERE.html')).href);
  await page.waitForFunction(()=>document.querySelector('video').duration>180,null,{timeout:12000});
  const player=page.locator('video');
  assert.ok(await player.evaluate(p=>p.duration<=300&&p.videoWidth===1536));
  await player.evaluate(p=>p.muted=true);
  for(const index of [2,3,4,5,6,7]){
    const b=page.locator('[data-t]').nth(index);
    await b.click();
    await page.waitForFunction(t=>{const v=document.querySelector('video');return !v.paused&&!v.seeking&&v.currentTime>Number(t)+.12&&v.currentTime<Number(t)+3},await b.getAttribute('data-t'),{timeout:8000});
  }
  await player.evaluate(p=>p.pause());
  for(const width of [360,1360]){
    await page.setViewportSize({width,height:874});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  }
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:'.test-data/delivery.png'});
  await page.goto(pathToFileURL(join(root,'public/coverage.html')).href);
  await page.waitForSelector('#rows tr');
  assert.equal(await page.locator('#rows tr').count(),215);
  assert.equal(await page.locator('#rows tr:visible').count(),113);
  assert.deepEqual(warnings,[]);
  console.log('Offline video, seeking, layouts and matrix OK');
}finally{await browser.close()}
