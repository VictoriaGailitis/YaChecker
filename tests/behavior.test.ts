import {test} from 'node:test';
import assert from 'node:assert/strict';
import {engine} from '../src/registry.ts';
import {emptyStudy} from '../src/deep.ts';
import {graph} from '../src/deep-code.ts';
import {collectCode} from '../src/static.ts';
import {blank,type Job} from '../src/model.ts';
import {makeReport,updateMemory,type Memory} from '../src/report.ts';

test('Сохранение по условию и WebGL с проверкой контекста не дают сигналов',()=>{
  const study=emptyStudy(),flow=graph(study.code);
  collectCode('safe.js',`
    if(!localStorage.getItem('score'))localStorage.setItem('score',0);
    const gl=canvas.getContext('webgl');if(gl)gl.clear(0);
    // localStorage.setItem('score',0)
  `,()=>{},flow);
  assert.deepEqual(study.code.hints,[]);
});
test('Сопоставляем источник сброса через явный импорт с записью после перезагрузки',()=>{
  const study=emptyStudy(),flow=graph(study.code);
  collectCode('a.mjs',"import {restore as boot} from './b.js';boot()",()=>{},flow);
  collectCode('b.js',"export function restore(){localStorage.setItem('score',0)}",()=>{},flow);
  flow.finish();
  study.activity.storage=[{kind:'localStorage',key:'score',result:'reset'}];
  const {issues}=engine.run('behavior',study);
  assert.equal(issues.length,1);
  assert.match(issues[0].evidence,/нулём.*a.mjs#main → b.js#restore/);
  assert.equal(issues[0].location,'b.js:1:27');
});
test('Неполный цикл рекламы, отсутствие языка и аудио не засчитываются как успех',()=>{
  const study=emptyStudy();
  study.activity.ads=['game.start','onOpen'];
  const {issues,runs}=engine.run('behavior',study);
  assert.equal(issues.length,0);
  for(const id of ['ads','audio','language','storage','pause','signin','rotation'])
    assert.equal(runs.find(r=>r.checkId==='behavior.'+id)?.state,'skipped');
});
test('Отсутствующий сканер и другой ключ не закрывают старые карточки',()=>{
  const memory=new Map<string,Memory>();
  const job:Job={scope:'behavior',projectId:'test',profile:'fixture-adapter',queuedAt:0,startedAt:0,
    runId:'test',fileName:'test.zip',previousRunId:null,sha256:''};
  function report(initial:boolean){
    const d=blank('test'),study=emptyStudy();
    d.analysis={files:['a.js'],issues:[],limitations:[]};
    study.code.semgrep=initial?{scanned:['a.js'],matches:[{id:'foo',label:'test',file:'a.js',line:1,col:1}]}:
      {scanned:[],matches:[],reason:'Не установлен'};
    study.activity.storage=[{kind:'SDK',key:initial?'level':'gems',result:initial?'reset':'same'}];
    d.runtime={executionState:'completed',anchor:'test',events:[],study:{...study,...engine.run('behavior',study)}};
    return makeReport(job,d,memory,!initial);
  }
  updateMemory(memory,report(true));
  const after=report(false);
  assert.equal(after.changes.filter(c=>c.change==='unknown'&&c.issue.group==='behavior').length,2);
  assert.equal(after.ruleResults!.find(c=>c.checkId==='audit.semgrep')?.executionState,'interrupted');
});
