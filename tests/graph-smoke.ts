import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import {walk,type Visit} from '../src/paths.ts';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

const browser=await chromium.launch(browserOptions());
await mkdir('.test-data',{recursive:true});
const tmp=await mkdtemp(resolve('.test-data/graph-'));
try{
  const visit:Visit=async fn=>{
    const page=await browser.newPage();
    try{
      await page.setContent(`<html><body><script>
        const labels=['Настройки','Управление','Помощь','Обучение','Правила','Назад'];
        function show(i){
          document.body.innerHTML='<h1>Шаг '+i+'</h1><button>'+labels[i]+'</button><button>Купить</button>';
          document.querySelector('button').onclick=()=>show(i+1);
        }
        show(0);
      </script></body></html>`);
      await fn(page,{events:[],executionState:'completed'});
    }finally{await page.close()}
  };
  const graph=await walk('desktop',join(tmp,'frame.png'),[],{prior:[],previous:[]},visit,
    async()=>{throw Error('unexpected OCR')},Date.now()+23000);
  assert.equal(graph.limited,undefined);
  assert.equal(graph.coverage?.depth,5);
  assert.equal(graph.coverage?.ignored,6);
  assert.equal(graph.coverage?.untried,1);
  assert.equal(graph.coverage?.actions.at(-1)?.reason,'Предел глубины');
  const ui=await browser.newPage();
  await ui.setContent('<div id="trail" class="journey"><div class="pathBoard"></div></div>');
  for(const css of ['style','graph'])await ui.addStyleTag({path:'public/'+css+'.css'});
  await ui.addScriptTag({path:'public/graph.js'});
  await ui.evaluate(g=>{
    const trail=document.getElementById('trail')!;
    (window as any).gamecheckGraph(trail,g,g.edges[0],(path:string)=>trail.dataset.selected=path);
  },graph);
  await ui.locator('.gcGraphDetails summary').click();
  await ui.locator('button.gcGraphStep').last().click();
  assert.equal(await ui.locator('#trail').getAttribute('data-selected'),'settings/controls/help/guide/rules');
  for(const width of [360,1280]){
    await ui.setViewportSize({width,height:880});
    assert.ok(await ui.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  console.log('Graph OK',graph.coverage);
}finally{
  await browser.close();
  await rm(tmp,{recursive:true,force:true,maxRetries:3});
}
