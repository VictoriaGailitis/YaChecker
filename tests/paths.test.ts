import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareRoute,verifyRoute,type Edge,type Paths,type Route} from '../src/paths.ts';
import {purpose,selections,type Screen} from '../src/path-screen.ts';
import {engine} from '../src/registry.ts';
import type {Issue,Runtime} from '../src/model.ts';

const route:Route={view:'mobile',keys:['settings','sound'],labels:['Настройки','Звук'],anchors:['menu','options'],destination:'mixer',frame:2};
function sample(){
  const edge:Edge={...route,labels:['Settings','Audio'],x:270,y:450,source:'DOM',scrolled:true,from:1,to:2,noise:0,change:15,confirmed:true,events:[],faults:[]};
  const map:Paths={view:'mobile',nodes:[],edges:[edge],clicks:2,branches:1,stops:[],issues:[],
    replays:[{route,runId:'prev',state:'reached'}]};
  const runtime:Runtime={executionState:'completed',maps:[map],events:[]};
  const issue:Issue={checkId:'js.uncaught',group:'js',route,location:'main.js:6',title:'Error',description:'',evidence:'',fingerprint:'js',fix:'',verify:''};
  return {runtime,edge,map,issue};
}
test('Назначение кнопки сохраняется при смене подписи, координат и прокрутке',()=>{
  const {edge,issue,runtime}=sample();
  assert.equal(purpose('⚙'),purpose('Settings'));
  assert.equal(purpose('Звук'),purpose('Аудио'));
  assert.equal(compareRoute(route,edge),undefined);
  assert.ok(verifyRoute(issue,runtime).proof);
});
test('Иной экран, другое устройство и пропущенная реакция не подтверждают исправление',()=>{
  for(const change of [{view:'desktop' as const},{destination:'shop'},{anchors:['menu','other']},{confirmed:false},
    {incomplete:'timeout'},{faults:['js.uncaught']},{from:2}]){
    const {edge,issue,runtime}=sample();
    Object.assign(edge,change);
    assert.equal(verifyRoute(issue,runtime).proof,undefined);
  }
  const {runtime,map,issue}=sample();
  map.replays[0].state='blocked';
  assert.equal(verifyRoute(issue,runtime).proof,undefined);
});
test('Ресурс должен успешно загрузиться на последнем шаге прежнего пути',()=>{
  const {edge,runtime,issue}=sample();
  issue.group='resources';issue.target='/audio.json';
  const ok={type:'http' as const,status:200,url:issue.target,atMs:80};
  runtime.events.push(ok);
  runtime.maps![0].edges.push({...edge,keys:['help'],events:[ok]});
  edge.events=[{...ok,status:500},{...ok,url:'/other.json'}];
  assert.equal(verifyRoute(issue,runtime).proof,undefined);
  edge.events.push(ok);
  assert.match(verifyRoute(issue,runtime).proof!,/HTTP 200/);
});
test('Выбор пропускает опасные, противоречивые и неоднозначные действия',()=>{
  for(const label of ['Войти','Купить','Удалить','Play for $10','Reset','Смотреть рекламу','Получить'])assert.equal(purpose(label),undefined);
  const state:Screen={anchor:'menu',signature:'menu',modal:false,title:'Menu',canvas:false,partial:false,unnamed:0,
    items:[{key:'play',label:'Play',source:'DOM',box:{x:0,y:0,width:80,height:20}}]};
  assert.ok(selections(state,'play').item);
  state.items[0].conflict=true;
  assert.ok(!selections(state,'play').item);
  state.items[0].conflict=false;
  state.items.push({...state.items[0],label:'Start'});
  assert.ok(!selections(state,'play').item);
});
test('Первый запуск не заявляет об успешном повторе или сравнении',()=>{
  const {map}=sample();
  map.replays=[];
  const result=engine.run('paths',{maps:[map]});
  assert.equal(result.runs.find(r=>r.checkId==='path.visual')?.state,'skipped');
  assert.equal(result.runs.find(r=>r.checkId==='path.replay')?.state,'skipped');
  assert.equal(result.runs.find(r=>r.checkId==='path.discovery')?.state,'interrupted');
});
