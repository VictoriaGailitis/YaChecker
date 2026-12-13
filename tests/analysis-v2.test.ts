import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CallGraph} from '../src/call-graph.ts';
import {collectCode} from '../src/static.ts';
import {ContextCollector,linkedQuestion} from '../src/context.ts';

function inspect(files:Record<string,string>){
  const graph=new CallGraph(),collector=new ContextCollector();
  for(const [file,source] of Object.entries(files))
    assert.deepEqual(collectCode(file,source,()=>{},undefined,collector,graph),[]);
  return {collector,...graph.finish()};
}
test('Вызовы через namespace, реэкспорт и default с условиями и передачей параметра',()=>{
  const r=inspect({
    'app.mjs':"import * as lib from './lib/entry.js';\nif (ready) lib.go(0)",
    'lib/entry.js':"export {start as go} from './start.js'",
    'lib/start.js':"import persist from './store.js';export function start(v){if(!signedIn)return;persist(v)}",
    'lib/store.js':"export default function save(value){localStorage.setItem('record',value)}"
  });
  assert.equal(r.linked,2);
  assert.equal(r.routes.length,1);
  assert.match(r.routes[0].path,/app.mjs:2:12.*start.*save.*localStorage.setItem/);
  assert.deepEqual(r.routes[0].conditions,['если ready','после выхода при !signedIn','Первый параметр получает начальное значение']);
  assert.ok(r.routes[0].entry);
});
test('Контекст включает позицию и вызов из другого файла без сохранения строковых литералов условий',()=>{
  const r=inspect({
    'index.html':`<script type="module">import {ask as connect} from './menu.js'; if(mode==='private-secret') connect()</script>`,
    'menu.js':'export const ask=()=>FB.login(handle)'
  });
  const x=r.routes[0];
  assert.equal(x.location,'menu.js:1:22');
  assert.ok(x.linked);
  assert.ok(!JSON.stringify(x).includes('private-secret'));
  const q=linkedQuestion(r.collector.items[0],x);
  assert.match(q.code,/Возможная цепочка.*index.html/);
  assert.ok(q.code.length<=840);
});
test('Затенённый импорт и отсутствующий экспорт не связываются с функцией',()=>{
  const r=inspect({
    'index.js':"import {draw,save} from './hidden.js'; function boot(draw){draw()} boot(()=>{}); save()",
    'hidden.js':"export function draw(){audio.play()} function save(){localStorage.clear()}"
  });
  assert.equal(r.routes.length,2);
  assert.ok(r.routes.every(x=>!x.linked));
});
test('Цикл, ограничение числа вызовов и цепочка вызовов методов',()=>{
  const r=inspect({'main.js':'function boot(){save()}function save(){boot();canvas.getContext("webgl").flush()}boot()'});
  assert.equal(r.collector.items.length,1);
  assert.match(r.routes[0].path,/boot.*save.*getContext/);
  assert.ok(inspect({'large.js':'f();'.repeat(3010)}).limited);
});
test('Эксперимент использует ровно 60 авторских примеров, тестовые наблюдения и сверку входов',async()=>{
  const benchmark=new URL('../experiments/context-v2/score.mjs',import.meta.url);
  const {prepare,score,model}=await import(benchmark.href);
  const data=prepare();
  const answers=data.rows.map(({id}:{id:string})=>({id,choice:'unclear'}));
  const result=score(data,{model,hash:data.hash,batches:[{answers,ms:0}]});
  assert.equal(data.rows.length,60);
  assert.deepEqual(result.counts,{risk:20,safe:20,unclear:20});
  assert.equal(result.metrics.ai.abstentions,60);
  assert.ok(result.metrics.runtime.riskDetected>result.metrics.static.riskDetected);
  assert.throws(()=>score(data,{model,hash:'changed'}),/изменился/);
});
