import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url)));
const texts=read('cases.json');
const data=['result','ocr','vision'].map(n=>read(n+'.json'));
for(const s of data){
  assert.equal(s.gpuLayers,0);
  assert.ok(s.serverPeakRssMiB>0);
  for(const split of ['dev','eval']){
    const r=s[split],cases=texts.filter(([id])=>id.startsWith(split));
    assert.equal(r.aiStatus,'completed');
    assert.deepEqual(r.rows.map(t=>[t.id,t.expected,t.text]),cases);
    const matrix={};
    for(const label of ['real','virtual','unclear'])matrix[label]={real:0,virtual:0,unclear:0};
    for(const t of r.rows){
      assert.ok(t.tokens>0&&t.tokens<s.context&&t.requestMs>0);
      assert.ok(Math.abs(Object.values(t.probabilities).reduce((x,y)=>x+y)-1)<1e-5);
      assert.equal(t.probabilities[t.ai],Math.max(...Object.values(t.probabilities)));
      matrix[t.expected][t.ai]++;
    }
    assert.deepEqual(r.ai.matrix,matrix);
    assert.equal(r.ai.exact,r.rows.filter(t=>t.ai===t.expected).length);
    assert.equal(r.ai.trueAlerts,matrix.real.real);
    assert.equal(r.ai.falseAlertsOnVirtual,matrix.virtual.real);
    assert.equal(r.ai.alertsOnAmbiguousText,matrix.unclear.real);
    assert.equal(r.utility,matrix.real.real>=r.dictionary.trueAlerts&&matrix.virtual.real<r.dictionary.falseAlertsOnVirtual&&matrix.unclear.real<=r.dictionary.alertsOnAmbiguousText);
  }
  const {ai:a,timing}=s.eval;
  console.log(s.mode||'text',a.exact,a.trueAlerts,a.falseAlertsOnVirtual,a.alertsOnAmbiguousText,s.serverPeakRssMiB,timing);
}
for(const split of ['dev','eval']){
  assert.deepEqual(data[1][split].rows.map(r=>r.frame.hash),data[2][split].rows.map(r=>r.frame.hash));
  assert.equal(new Set(data[1][split].rows.map(r=>r.frame.hash)).size,data[1][split].rows.length);
}
