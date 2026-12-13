import {existsSync,readFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]||'.');
for(const file of ['README.md','docs/demo.md','docs/setup.md','docs/status.md','docs/acceptance.md','docs/analysis-v2.md','docs/publication.md','docs/coverage.md','docs/exploration-v2.md','docs/rule-engine.md','infra/README.md','editor/README.md','qa/README.md']){
  const p=join(root,file),src=readFileSync(p,'utf8');
  for(const m of src.matchAll(file.endsWith('html')?/(?:src|href)="([^"]+)"/g:/\]\(([^)]+)\)/g)){
    if(!m[1].startsWith('http')&&!m[1].startsWith('#'))assert.ok(existsSync(resolve(dirname(p),m[1].split('#')[0])),file+' -> '+m[1]);
  }
}
for(const f of ['docs/pitch.html','docs/pitch.pdf','docs/defense.mp4','YaChecker-0.2.0.vsix','reports/core/summary.json','reports/stability/summary.json'])assert.ok(existsSync(join(root,f)),f);
assert.ok(!existsSync(join(root,'START-HERE.html')));
assert.match(readFileSync(join(root,'docs/pitch.pdf')).subarray(0,5).toString(),/^%PDF-/);
console.log('Links and artifacts OK');
if(process.argv.includes('--files-only'))process.exit();
const browser=await chromium.launch({channel:process.env.GAMECHECK_VIDEO_BROWSER||'chrome',headless:true,chromiumSandbox:true});
try{
  const page=await browser.newPage({viewport:{width:1340,height:930}});
  const warnings=[];
  page.on('pageerror',e=>warnings.push(e.message));
  await page.goto(pathToFileURL(join(root,'docs/defense.mp4')).href);
  await page.waitForFunction(()=>document.querySelector('video')?.duration>180,null,{timeout:12000});
  const player=page.locator('video');
  assert.ok(await player.evaluate(p=>p.duration<=300&&p.videoWidth===1440&&p.videoHeight===810));
  for(const t of [1,22,53,78,97,115,143,176,184]){
    await player.evaluate(async (v,t)=>{v.muted=true;v.currentTime=t;await v.play()},t);
    await page.waitForFunction(t=>{const v=document.querySelector('video');return !v.paused&&!v.seeking&&v.currentTime>t+.08},t,{timeout:8000});
  }
  await player.evaluate(p=>p.pause());
  await page.goto(pathToFileURL(join(root,'public/coverage.html')).href);
  await page.waitForSelector('#rows tr');
  assert.equal(await page.locator('#rows tr').count(),215);
  assert.equal(await page.locator('#rows tr:visible').count(),113);
  assert.deepEqual(warnings,[]);
  console.log('Offline video, seeking and matrix OK');
}finally{await browser.close()}
