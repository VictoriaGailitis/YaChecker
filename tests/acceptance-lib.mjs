import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {registry} from '../src/registry.ts';

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function verifyRun(key,expected,measurement,raw){
  assert.equal(measurement.key,key);
  assert.equal(measurement.exitCode,0,key+' not completed');
  assert.ok(measurement.samples>0&&measurement.peakRssMiB>0&&measurement.elapsedMs>0);
  assert.deepEqual(Object.keys(measurement.reports).sort(),Object.keys(expected).map(n=>n+'.json').sort(),key+' incomplete');
  for(const name of Object.keys(expected)){
    assert.equal(sha(raw.get(name)),measurement.reports[name+'.json'],name+' changed since measurement');
  }
}
export function match(expected,actual){
  const missing=expected.slice(), unexpected=[];
  for(const id of actual){
    const idx=missing.indexOf(id);
    if(idx<0)unexpected.push(id);
    else missing.splice(idx,1);
  }
  return {TP:expected.length-missing.length,FP:unexpected.length,FN:missing.length,missing,unexpected};
}
export function rowFor(name,expected,r){
  assert.ok(r.runId&&!r.demo&&!r.fixtureSample&&r.durationMs>=0&&Number.isFinite(r.durationMs));
  assert.deepEqual(r.checks.map(c=>c.group),['zip','resources','js','sdk']);
  // The seven measured baseline suites predate the optional publication and JS modules.
  const ids=Object.values(registry).filter(c=>r.ruleResults.length!==48||!['publication','context'].includes(c.source)).map(c=>c.id);
  assert.deepEqual(r.ruleResults.map(c=>c.checkId).sort(),ids.sort(),name+' registry');
  for(const c of r.ruleResults)assert.equal(c.version,registry[c.checkId].version);
  const live=[],manual=[],history={resolved:0,unknown:0,returned:0};
  for(const {issue:i,change} of r.changes){
    if(change==='limit')continue;
    assert.ok(i.title&&i.evidence&&i.location&&i.fix&&i.verify,name+' incomplete '+i.checkId);
    if(change in history&&!i.review)history[change]++;
    if(['unknown','resolved'].includes(change))continue;
    assert.ok(['first','new','persistent','returned'].includes(change));
    assert.equal(!!i.review,registry[i.checkId].review);
    (i.review?manual:live).push(i.checkId);
  }
  assert.equal(live.length,r.active,name+' active');
  assert.equal(manual.length,r.reviews,name+' reviews');
  const statuses={passed:0,problem:0,inconclusive:0};
  const execution={completed:0,skipped:0,timed_out:0,interrupted:0};
  for(const c of r.checks){
    assert.ok(Object.hasOwn(statuses,c.status)&&Object.hasOwn(execution,c.executionState));
    statuses[c.status]++;
    execution[c.executionState]++;
  }
  return {name,scope:r.scope,profile:r.profile,runId:r.runId,sha256:r.sha256,durationMs:r.durationMs,queueMs:r.queueMs,
    expected,live,manual,history,statuses,execution,pattern:r.checks.map(c=>({passed:'P',problem:'F',inconclusive:'U'})[c.status]).join(''),
    returnedIds:r.changes.filter(c=>c.change==='returned'&&!c.issue.review).map(c=>c.issue.checkId),
    prior:r.changes.filter(c=>!c.issue.review&&['resolved','unknown'].includes(c.change))
      .map(c=>({id:c.issue.checkId,change:c.change})),
    replays:(r.runtime.maps||[]).flatMap(g=>g.replays.map(p=>({view:g.view,state:p.state,reason:p.reason}))),
    ...match(expected,live)};
}
export function total(rows){
  const sum=f=>rows.reduce((a,r)=>a+f(r),0);
  const counts=k=>Object.fromEntries(Object.keys(rows[0][k]).map(field=>[field,sum(r=>r[k][field])]));
  const durations=rows.map(r=>r.durationMs).sort((a,b)=>a-b);
  const percentile=p=>durations[Math.ceil(p*rows.length)-1];
  return {runs:rows.length,TP:sum(r=>r.TP),FP:sum(r=>r.FP),FN:sum(r=>r.FN),manual:sum(r=>r.manual.length),
    history:counts('history'),statuses:counts('statuses'),execution:counts('execution'),
    durationMs:sum(r=>r.durationMs),queueMs:sum(r=>r.queueMs),p50Ms:percentile(.50),p95Ms:percentile(.95)};
}
