import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {canvasStamp,sameCanvas,summarizePaths} from '../src/path-coverage.ts';
import {compareRoute,verifyRoute,type Edge,type Paths} from '../src/paths.ts';
import {purpose} from '../src/path-screen.ts';
import type {Issue} from '../src/model.ts';

const edge:Edge={from:0,to:1,view:'desktop',anchors:['home'],keys:['guide'],labels:['Обучение'],destination:'step',
  frame:1,x:100,y:100,source:'DOM',confirmed:true,scrolled:false,change:20,noise:0,events:[],faults:[]};
const graph:Paths={view:'desktop',nodes:[
  {id:0,title:'Игра',signature:'start',modal:false,controls:['Обучение','Язык'],unnamed:1,ignored:2,
    actions:[{key:'guide',label:'Обучение'},{key:'language',label:'Язык'}]},
  {id:1,title:'Язык',signature:'step',modal:true,controls:['Назад'],unnamed:0,actions:[{key:'back',label:'Назад'}]}
],edges:[edge],replays:[],issues:[],stops:[{from:0,key:'language',path:'language',reason:'Пропуск'}],branches:1,clicks:1};

test('Покрытие считает пару экран и действие один раз, возвращает причины пропуска',()=>{
  const g=structuredClone(graph);
  g.edges.push({...edge,keys:['play','back','guide'],faults:['js.uncaught']});
  const c=summarizePaths(g,5);
  assert.equal(c.actions.length,3);
  assert.equal(c.faults,1);
  assert.equal(c.untried,2);
  assert.equal(c.actions[1].reason,'Пропуск');
  assert.equal(c.depth,3);
  assert.equal(c.unnamed,1);
  assert.equal(c.ignored,2);
  assert.equal(c.actions[0].path,'play/back/guide');
});
test('Сходство кадров Canvas допускает малый шум, явная смена экрана блокирует подтверждение',async()=>{
  const stamp=async(background:string)=>canvasStamp(await sharp({create:{width:320,height:180,channels:3,background}}).png().toBuffer());
  const a=await stamp('#223344'),b=await stamp('#243446'),c=await stamp('#f6e9c0');
  assert.ok(sameCanvas(a,b));
  assert.ok(!sameCanvas(a,c));
  const old={...edge,stamps:[a,a]};
  assert.equal(compareRoute(old,{...edge,stamps:[b,a]}),undefined);
  assert.match(compareRoute(old,{...edge,stamps:[a,c]})!,/Canvas/);
  assert.match(compareRoute(old,edge)!,/Canvas/);
  const issue:Issue={route:edge,group:'js',checkId:'js.uncaught',title:'Failure',fingerprint:'err',
    location:'sample.js',description:'',fix:'',verify:'',evidence:''};
  const result=verifyRoute(issue,{events:[],executionState:'completed',
    maps:[{...graph,edges:[{...edge,visualOnly:true}],replays:[{route:edge,runId:'test',state:'reached'}]}]});
  assert.equal(result.proof,undefined);
});
test('Дополнительные действия распознаются по полной подписи',()=>{
  assert.equal(purpose('Таблица рекордов'),'records');
  assert.equal(purpose('Controls'),'controls');
  assert.equal(purpose('Accessibility'),'accessibility');
  for(const text of ['Обучение за монеты','Войти в рейтинг','Controls & buy','Reset'])assert.equal(purpose(text),undefined);
});
