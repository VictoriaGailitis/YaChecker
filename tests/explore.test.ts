import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reaction,uniqueAction,type Exploration} from '../src/explore.ts';
import {engine} from '../src/registry.ts';
import type {Choice} from '../src/vision.ts';

const button=(label:string):Choice=>({source:'DOM',label,box:{x:0,y:0,width:100,height:46}});
test('Не нажимаем неоднозначные и потенциально опасные кнопки',()=>{
  for(const label of ['Купить','Войти','Играть за 100 ₽','Start purchase','Удалить','Перезапустить'])
    assert.equal(uniqueAction([button(label)],[]),undefined);
  assert.equal(uniqueAction([button('Play'),button('Играть')],[]),undefined);
  assert.equal(uniqueAction([button('Start')],['Play']),undefined);
  assert.equal(uniqueAction([button(' ПАУЗА ')],['Play'])?.label,' ПАУЗА ');
  assert.equal(uniqueAction([button('Настройки')],[])?.label,'Настройки');
});
test('Учитываем шум всего экрана, область кнопки и ошибки после нажатия',()=>{
  assert.equal(reaction(23,28,false,20,21),'uncertain');
  assert.equal(reaction(0,0,false),'uncertain');
  assert.equal(reaction(0,.5,false,0,12),'changed');
  assert.equal(reaction(0,90,true),'error');
});
test('Недоступный OCR не доказывает исчезновение кнопки',()=>{
  const trace:Exploration={engines:[],steps:[],menu:{buttons:[button('Играть')],contours:[],words:[]}};
  const result=engine.run('explore',{views:[{view:'desktop',trace},
    {view:'mobile',trace:{...trace,ocrError:'OCR unavailable',menu:{...trace.menu,buttons:[]}}}]});
  assert.equal(result.issues.length,0);
  assert.equal(result.runs.find(r=>r.checkId==='vision.ocr')?.state,'interrupted');
  assert.equal(result.runs.find(r=>r.checkId==='scene.hit_area')?.state,'skipped');
  assert.equal(result.runs.find(r=>r.checkId==='vision.missing')?.tested.length,0);
});
