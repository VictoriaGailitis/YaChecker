import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build,embed} from '../scripts/coverage.mjs';
import {registry} from '../src/registry.ts';

const data=JSON.parse(JSON.stringify(await build()));
const {stats,rows,rules}=data;
test('Матрица, автономная страница и реестр согласованы',async()=>{
  const html=await readFile('public/coverage.html','utf8');
  assert.equal(embed(html,data)===html,true,'Обновите страницу через node scripts/coverage.mjs');
  assert.deepEqual(JSON.parse(await readFile('public/coverage.json','utf8')),data);
  assert.deepEqual(rules.map(r=>r.id),Object.keys(registry));
  assert.equal(stats.mapped+rules.filter(r=>r.standalone).length,stats.rules);
  for(const [path] of html.matchAll(/(?:href|src)="coverage\.[a-z]+"/g))await readFile('public/'+path.split('"')[1]);
});
test('Пункты, рекомендации, группы и упразднённые строки считаются раздельно',()=>{
  assert.equal(stats.rows,215);assert.equal(stats.numbered,157);assert.equal(stats.active,113);
  assert.equal(stats.full+stats.partial+stats.lab+stats.manual,stats.active);
  assert.deepEqual(rows.filter(r=>r.kind==='requirement'&&r.category==='full').map(r=>r.id),['1.21','1.22']);
  assert.ok(rows.filter(r=>r.category==='obsolete').every(r=>r.rules.length===0));
  assert.equal(rows.find(r=>r.id==='2.7').category,'partial');
  assert.equal(rows.find(r=>r.id==='3.7').category,'lab');
  assert.equal(rows.find(r=>r.id==='1.19.4').category,'manual');
  for(const r of rows){
    assert.ok(r.note&&r.topic&&r.id);
    assert.equal(new URL(r.source).origin,'https://yandex.ru');
    assert.equal(new Set(r.rules).size,r.rules.length);
    if(['full','partial'].includes(r.category))assert.ok(r.rules.length);
    if(r.category==='full')assert.ok(r.rules.every(id=>!registry[id].review));
  }
});
