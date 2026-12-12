import {test} from 'node:test';
import assert from 'node:assert/strict';
import {match,verifyRun,sha} from './acceptance-lib.mjs';

test('One matching ID consumes only one expected occurrence',()=>{
  assert.deepEqual(match(['a','a','b'],['a','b','b','c']),{TP:2,FP:2,FN:1,missing:['a'],unexpected:['b','c']});
});
test('Partial, failed and stale benchmarks cannot supply current measurements',()=>{
  const measurement={key:'x',exitCode:0,samples:30,elapsedMs:6000,peakRssMiB:30,reports:{'a.json':sha('v1')}};
  const check=(patch={},data='v1')=>verifyRun('x',{a:[]},{...measurement,...patch},new Map([['a',data]]));
  check();
  assert.throws(()=>check({exitCode:1}));
  assert.throws(()=>check({exitCode:null}));
  assert.throws(()=>check({reports:{}}));
  assert.throws(()=>check({},'v2'));
});
