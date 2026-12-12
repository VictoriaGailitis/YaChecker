import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {readFile,access} from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=new URL('../reports/acceptance/index.html',import.meta.url);
const {totals,suites,rules}=JSON.parse(await readFile(new URL('summary.json',base)));
const browser=await chromium.launch(browserOptions());
try{
  const page=await browser.newPage({viewport:{width:1280,height:880}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base.href);
  const count=()=>page.locator('#list tr:visible').count();
  assert.equal(await count(),totals.runs);
  for(const href of await page.locator('a').evaluateAll(nodes=>nodes.map(a=>a.href))){
    assert.ok(href.startsWith('file:'));
    await access(new URL(href));
  }
  await page.screenshot({path:'docs/acceptance.png'});
  await page.selectOption('#suite','paths');
  assert.equal(await count(),suites.find(s=>s.key==='paths').totals.runs);
  await page.selectOption('#flag','unknown');
  assert.equal(await count(),3);
  await page.fill('input','drift');
  assert.equal(await count(),1);
  await page.selectOption('#flag','resolved');
  await page.fill('input','resource.http');
  assert.equal(await count(),1);
  assert.equal(await page.locator('#list tr:visible a').innerText(),'paths-4');
  await page.setViewportSize({width:375,height:720});
  await page.locator('summary').click();
  assert.equal(await page.locator('details tbody tr').count(),rules.length);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('QA HTML OK');
}finally{await browser.close()}
