import assert from 'node:assert/strict';
import type {Report} from '../src/model.ts';

export function validatePathSeries(results:Map<string,Report>){
  const expected:Record<string,string[]>={
    '1':['first/js.uncaught','first/resource.http'],
    '2':['resolved/js.uncaught','persistent/resource.http','new/js.unhandled_rejection'],
    '3':['unknown/resource.http','resolved/js.unhandled_rejection'],
    '4':['resolved/resource.http'],
    '5':['returned/js.uncaught'],
    drift:['unknown/js.uncaught'],
    guard:['unknown/js.uncaught']
  };
  for(const [v,r] of results){
    assert.equal(r.scope,'paths');
    assert.equal(r.runtime.executionState,'completed');
    assert.equal(r.ruleResults?.filter(c=>c.group==='paths').length,3);
    const maps=r.runtime.maps!;
    assert.equal(maps.length,2);
    for(const g of maps){
      assert.equal(g.limited,undefined);
      assert.ok(g.clicks<=18&&g.edges.length<=10);
      assert.equal(new Set(g.nodes.map(n=>n.signature)).size,g.nodes.length);
      assert.equal(new Set(g.edges.map(e=>e.keys.join('/'))).size,g.edges.length);
      assert.ok(g.edges.every(e=>e.keys.length<=3&&g.nodes[e.to]&&g.nodes[e.from]));
      assert.ok(g.edges.some(e=>e.keys.join('/')==='play/pause/resume'));
      if(v==='guard'){
        assert.ok(g.nodes.some(n=>n.unnamed>0));
        assert.ok(g.stops.some(s=>s.reason.includes('противоречат')));
        assert.ok(g.stops.some(s=>s.reason.includes('несколько')));
        assert.ok(!g.edges.some(e=>e.keys.includes('rules')||e.keys.includes('sound')));
      }
    }
    if(!results.has('1'))continue;
    if(v==='1'||['1','2','3','4','5'].slice(0,Number(v)||5).every(n=>results.has(n))){
      assert.deepEqual(r.changes.map(c=>c.change+'/'+c.issue.checkId).sort(),expected[v].sort(),'Версия '+v);
    }
    const [desktop,mobile]=maps;
    const audio=mobile.edges.find(e=>e.keys.join('/')==='settings/sound');
    if(v==='1'){
      assert.ok(desktop.edges.some(e=>e.keys.join('/')==='help/rules/back'&&e.to===0));
      assert.equal(r.changes.find(c=>c.issue.group==='js')?.issue.route?.view,'desktop');
      assert.equal(r.changes.find(c=>c.issue.group==='resources')?.issue.route?.view,'mobile');
    }
    if(v==='2'){
      assert.ok(audio?.scrolled);
      assert.equal(audio.compare?.runId,results.get('1')?.runId);
      assert.equal(audio.labels[1],'Аудио');
      assert.equal(mobile.replays[0].state,'reached');
      assert.equal(mobile.edges[0].keys[0],'settings');
      assert.notEqual(mobile.edges[0].x,results.get('1')!.runtime.maps![1].edges[0].x);
    }
    if(v==='3'){
      assert.equal(mobile.replays[0].state,'blocked');
      assert.equal(mobile.replays[0].step,2);
      assert.ok(!audio);
      assert.ok(mobile.edges.some(e=>e.keys[0]==='help'&&e.events.some(o=>o.url==='/assets/audio.json'&&o.status===200)));
    }
    if(v==='4'&&results.has('2')){
      const fixed=r.changes.find(c=>c.issue.group==='resources');
      assert.match(fixed!.reason!,/HTTP 200/);
      assert.equal(fixed?.sourceRunId,results.get('2')!.runId);
    }
    if(v==='drift')assert.ok(desktop.replays.some(p=>p.state==='changed'));
  }
}
