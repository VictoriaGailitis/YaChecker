import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
await mkdir('.test-data',{recursive:true});
const base=await mkdtemp(resolve('.test-data/promo-ui-'));
const server=fork('src/server.ts',['--ml'],{env:{...process.env,PORT:'0',GAMECHECK_DATA:base}});
let browser;
try{
  const [url]=await Promise.race([once(server,'message'),once(server,'exit').then(()=>{throw Error('server exited')})]);
  browser=await chromium.launch(browserOptions());
  const page=await browser.newPage({viewport:{width:1340,height:940}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  const sizes=async()=>{
    for(const width of [360,1340]){
      await page.setViewportSize({width,height:940});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width+' '+page.url());
    }
  };
  const report=async selector=>{
    await page.waitForSelector(selector,{timeout:155000});
    await sizes();
    const path=url+'/runs/'+page.url().split('/').at(-1);
    const r=await (await page.request.get(path+'/report')).json();
    assert.equal(r.ruleResults.length,79);
    console.log(selector,r.fileName,r.durationMs);
    return r;
  };
  await page.goto(url);
  await page.locator('#addons summary').click();
  await sizes();
  await page.screenshot({path:'docs/publication-upload.png',fullPage:true});
  await page.setInputFiles('#publication','qa/publication/builds/media-3.zip');
  await page.click('#removePromo');
  assert.equal(await page.locator('#publication').evaluate(e=>e.files.length),0);
  await page.setInputFiles('#publication','qa/publication/builds/media-1.zip');
  await page.fill('#project','Новый комплект');
  await page.selectOption('#profile','fixture-adapter');
  await page.setInputFiles('#file','qa/publication/builds/release-1.zip');
  await page.click('#run');
  const a=await report('#publicationPanel');
  assert.ok(a.publicationFile);
  assert.ok(a.changes.some(c=>c.issue.checkId==='publication.cover'));
  assert.equal(await page.locator('[data-group=publication]').getAttribute('aria-pressed'),'true');
  await page.locator('#publicationPanel').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelectorAll('.promoCard img').length===7&&Array.from(document.querySelectorAll('.promoCard img')).every(e=>e.naturalWidth));
  for(const href of await page.locator('.promoCard a').evaluateAll(nodes=>nodes.map(n=>n.href))){
    const resp=await page.request.get(href);
    assert.equal(resp.status(),200);
    assert.match(resp.headers()['content-type'],/^image\/(png|jpeg)/);
  }
  await page.locator('#publicationPanel').screenshot({path:'docs/publication.png'});
  await page.click('a[href^="#retry/"]');
  await page.waitForSelector('#publication');
  assert.equal(await page.locator('#publication').evaluate(e=>e.files.length),0);
  await page.setInputFiles('#publication','qa/publication/builds/media-3.zip');
  await page.setInputFiles('#file','qa/publication/builds/release-3.zip');
  await page.click('#run');
  const fixed=await report('#publicationPanel');
  assert.equal(fixed.previousRunId,a.runId);
  assert.equal(fixed.active,0);
  assert.ok(fixed.changes.some(c=>c.issue.checkId==='publication.cover'&&c.change==='resolved'));
  await page.click('#new');
  await page.click('#publicationDemo');
  await report('#publicationPanel');
  await page.click('#next');
  await page.waitForSelector('.versions a:nth-child(2)[aria-current=true]',{timeout:120000});
  const second=await report('#publicationPanel');
  assert.equal(second.fileName,'release-2.zip');
  const exception=second.changes.findIndex(change=>change.issue.checkId==='js.uncaught'&&change.change==='new');
  assert.ok(exception>=0);
  assert.ok(await page.locator('.issue[data-id="'+exception+'"]').isVisible(),'Видна новая ошибка JS при включённой проверке материалов');
  await page.click('#new');
  await page.click('#contextDemo');
  const ai=await report('#contextPanel');
  assert.equal(ai.context.rows.length,6);
  assert.equal(ai.context.rows.find(row=>row.kind==='storage').observation,'reset');
  assert.ok(ai.context.rows.every(row=>row.choice));
  await page.locator('#contextPanel').screenshot({path:'docs/js-context.png'});
  await page.click('a[href^="#retry/"]');
  await page.waitForSelector('#aiContext');
  assert.ok(await page.isChecked('#aiContext'));
  assert.deepEqual(errors,[]);
  console.log('UI OK · upload, retry, examples, diagnostics, mobile');
}finally{
  await browser?.close();
  if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
  await rm(base,{recursive:true,force:true,maxRetries:4});
}
