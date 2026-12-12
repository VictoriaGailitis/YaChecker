import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ProjectTurns} from '../src/scheduling.ts';

test('Проекты чередуются, порядок версий каждого сохраняется',()=>{
  const turns=new ProjectTurns();
  const jobs=['A1','A2','A3','B1','B2','C1'].map(id=>({project:id[0],id}));
  const out=[];
  while(jobs.length){
    const next=turns.pick(jobs)!;
    out.push(next.id);
    jobs.splice(jobs.indexOf(next),1);
  }
  assert.deepEqual(out,['A1','B1','C1','A2','B2','A3']);
  assert.equal(turns.pick(jobs),undefined);
});
test('Новый проект не вытесняет уже ожидающих и не меняет порядок версий',()=>{
  const turns=new ProjectTurns();
  const next=(...list:string[])=>turns.pick(list.map(project=>({project})))?.project;
  assert.equal(next('A'),'A');
  assert.equal(next('A','B','C'),'B');
  assert.equal(next('A','B','C','D'),'C');
  assert.equal(next('A','B','D','E'),'A');
  assert.equal(next('A','B','E'),'B');
  assert.equal(next('E'),'E');
  assert.equal(next('E'),'E');
});
