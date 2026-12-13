import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildEngine,defineRule,type Rule} from '../src/engine.ts';
import {engine,registry} from '../src/registry.ts';
import {makeReport,updateMemory,type Memory} from '../src/report.ts';
import {blank,type Data,type Job,type Report} from '../src/model.ts';
import {collectCode} from '../src/static.ts';

const sample=defineRule<'code'>({
  id:'html.example',version:2,group:'code',source:'code',review:true,
  title:'Пример',method:'Наблюдаем атрибут alt',fix:'Проверьте подпись.',verify:'Повторите разбор HTML.',
  applies:f=>f.kind==='html'&&f.name==='alt',
  evaluate:f=>({hits:[{location:f.file+':'+f.line,evidence:f.name,file:f.file,target:f.file}]})
});
const job:Job={runId:'second',previousRunId:'first',profile:'trusted',scope:'menu',projectId:'history',fileName:'demo.zip',
  queuedAt:0,startedAt:0,sha256:''};
function build():Data{
  const d=blank('test');
  d.archive={entries:1,paths:['index.html'],hasIndex:true,bytes:55,executionState:'completed',issues:[]};
  d.analysis={files:['index.html'],issues:[],limitations:[]};
  d.runtime={reached:true,anchor:'same',executionState:'completed',events:[]};
  return d;
}
test('Реестр проверяет ID, источник, версию, группу и публичное описание',()=>{
  assert.equal(Object.values(registry).filter(r=>!['context','publication'].includes(r.source)).length,48);
  assert.equal(Object.values(registry).filter(r=>r.source==='context').length,6);
  assert.ok(Object.values(registry).filter(r=>r.source==='publication').length>=20);
  assert.throws(()=>buildEngine([sample,sample]),/ID/);
  assert.throws(()=>buildEngine([{...sample,source:'other'} as unknown as Rule<'code'>]),/источник/);
  assert.throws(()=>buildEngine([{...sample,group:'sdk'}]),/группа/);
  for(const version of [0,-1,1.2])assert.throws(()=>buildEngine([{...sample,version}]));
  assert.throws(()=>buildEngine([{...sample,fix:''}]));
  for(const entry of Object.values(registry)){
    assert.ok(Object.isFrozen(entry)&&entry.version===1);
    assert.ok(!('evaluate' in entry)&&!('applies' in entry));
  }
});
test('Новое правило на имеющихся фактах HTML работает без изменения парсера',()=>{
  const s=buildEngine([sample]).begin('code');
  collectCode('menu.html','<img alt="one"><img alt="two"><div id="alt"></div>',fact=>s.feed(fact));
  const {issues}=s.finish();
  assert.equal(issues.length,1);
  assert.equal(issues[0].ruleVersion,2);
  assert.equal(issues[0].review,true);
  assert.equal(issues[0].count,2);
  assert.equal(issues[0].evidence,'alt');
});
test('Исключение одной проверки не прерывает остальные и не подтверждает исправление',()=>{
  const bad={...sample,id:'html.fail',evaluate(){throw Error('failure')}};
  const invalid={...sample,id:'html.bad_filter',applies(){throw Error('bad filter')}};
  const s=buildEngine([bad,invalid,sample]).begin('code');
  collectCode('menu.html','<img alt="one">',fact=>s.feed(fact));
  const result=s.finish();
  assert.equal(result.issues.length,1);
  assert.deepEqual(result.runs.filter(r=>r.state==='interrupted').map(r=>r.checkId),['html.fail','html.bad_filter']);
  assert.ok(result.runs.every(r=>r.tested.length===0));
});
test('Старые отчёты совместимы с v1. Смена версии, сбой или отсутствие файла не закрывают карточку',()=>{
  const memory=new Map<string,Memory>();
  const issue=engine.run('code',{kind:'js',file:'index.html',name:'eval',api:'eval',assignment:false,hasArgument:true,line:1,col:1}).issues[0];
  delete issue.ruleVersion;
  const legacy={runId:'first',changes:[{issue,change:'first'}],runtime:{}} as Report;
  updateMemory(memory,legacy);
  const delta=(d:Data)=>makeReport(job,d,memory,true).changes.find(c=>c.issue.checkId===issue.checkId)!;
  assert.equal(delta(build()).change,'resolved');
  const broken=build();
  broken.analysis!.runs=[{checkId:issue.checkId,reason:'Сбой правила',tested:[],state:'interrupted'}];
  assert.equal(delta(broken).change,'unknown');
  broken.analysis!.runs![0].file='other.js';
  broken.analysis!.limitations=['other.js · ошибка разбора'];
  assert.equal(delta(broken).change,'resolved');
  broken.analysis!.runs![0].file='index.html';
  assert.equal(delta(broken).change,'unknown');
  const missing=build();
  missing.analysis!.files=[];
  assert.equal(delta(missing).change,'unknown');
  issue.ruleVersion=2;
  assert.equal(delta(build()).change,'unknown');
  assert.match(delta(build()).reason!,/версия правила/);
  const same=build();
  same.analysis!.issues=[{...issue,ruleVersion:1}];
  assert.equal(delta(same).change,'first');
  assert.match(delta(same).reason!,/версия правила/);
});
test('Неприменимые проверки пропущены, неподтверждённый SDK ограничен, исходные четыре группы сохранены',()=>{
  const r=makeReport(job,build(),new Map(),false);
  assert.deepEqual(r.checks.map(c=>c.group),['zip','resources','js','sdk']);
  assert.deepEqual(r.ruleResults?.map(x=>x.checkId),Object.keys(registry));
  assert.equal(r.ruleResults?.find(v=>v.checkId==='webgl.init')?.executionState,'skipped');
  assert.equal(r.ruleResults?.find(v=>v.checkId==='sdk.ready')?.status,'inconclusive');
  assert.equal(r.ruleResults?.find(v=>v.checkId==='security.clamav')?.executionState,'skipped');
});
