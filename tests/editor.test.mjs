import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import core from '../editor/core.cjs';
const read=name=>core.readReport('reports/'+name+'.json','qa/game').cards;

test('Diagnostics use only current locations, with reviews separated',()=>{
  assert.deepEqual(read('v2').filter(c=>c.pos).map(c=>c.pos.line),[138,135]);
  assert.equal(read('v3').filter(c=>c.pos).length,0);
  assert.equal(read('v4').filter(c=>c.active).length,0);
  assert.equal(read('v5')[0].change,'returned');
  assert.deepEqual(read('audit1').filter(c=>c.pos).map(c=>c.review),[false,true]);
  assert.match(core.prompt(read('paths-2')[0]),/Помощь → Правила/);
  assert.throws(()=>core.prompt(read('v3')[1]));
  assert.match(core.prompt(read('behavior-broken')[0]),/гипотезу/);
});
test('Editor follows source maps only inside the chosen directory',()=>{
  mkdirSync('.test-data',{recursive:true});
  const dir=mkdtempSync(resolve('.test-data/code-'));
  try{
    const root=join(dir,'game');
    mkdirSync(join(root,'src'),{recursive:true});
    writeFileSync(join(root,'src','level.ts'),'');
    writeFileSync(join(dir,'secret.js'),'');
    symlinkSync(dir,join(root,'outside'),'junction');
    for(const target of ['../secret.js','/../secret.js','//src/level.ts','C:/x.js','file:///x.js','outside/secret.js','src\\level.ts'])
      assert.equal(core.locate(root,target+':6:1'),undefined);
    const mapped=core.readReport('reports/behavior-map.json',root).cards[0];
    assert.equal(mapped.pos.relative,'src/level.ts');
    assert.equal(mapped.pos.line,6);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
