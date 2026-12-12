// Golden contract recorded before the rule engine migration. Never refresh on normal runs.
import {readFile,readdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=new URL('../reports/',import.meta.url),golden=new URL('legacy-reports.json',import.meta.url);
const read=async url=>JSON.parse(await readFile(url,'utf8'));
function contract(r){
  const status=c=>[c.checkId,c.status,c.executionState].join('/');
  const normalize=s=>s.replace(/Облако [a-f0-9]{7}/g,'Облако <token>').replace(/assets\/[a-f0-9]{7}\.svg/g,'assets/<token>.svg');
  const changes=r.changes.map(({change,issue:i})=>[change,i.checkId,normalize(i.fingerprint),i.review?'review':'',i.count||1]);
  return {checks:r.checks.map(status),extra:r.extraChecks?.flatMap(g=>[status(g),...g.rules.map(status)]),
    active:r.active,reviews:r.reviews??0,changes:changes.sort()};
}
if(process.argv.includes('--record-legacy')){
  const lines=[];
  for(const name of (await readdir(base)).sort()){
    if(!name.endsWith('.json')||name==='summary.json')continue;
    const report=await read(new URL(name,base));
    assert.ok(!report.ruleResults,'Refusing to overwrite legacy baseline with engine results');
    lines.push('  '+JSON.stringify(name)+': '+JSON.stringify(contract(report)));
  }
  await writeFile(golden,'{\n'+lines.join(',\n')+'\n}\n',{flag:'wx'});
  console.log(lines.length,'reports recorded');
}else{
  const baseline=await read(golden);
  let errors=0, revised=0;
  for(const [name,expected] of Object.entries(baseline)){
    try{
      const report=await read(new URL(name,base));
      assert.ok(report.ruleResults?.length,'Missing engine results');
      const result=contract(report);
      if(!expected.extra)delete result.extra;
      // The old audit-canvas capture timed out. The fixture now calls ready().
      // Accept only the exact corrected contract backed by the complete event sequence.
      if(name==='audit-canvas.json'){
        const phases=report.runtime.events.filter(e=>e.type==='sdk').map(e=>e.phase);
        assert.deepEqual(phases,['loaded','init','resolved','ready']);
        const corrected=structuredClone(expected);
        assert.equal(corrected.checks[3],'sdk.summary/inconclusive/timed_out');
        corrected.checks[3]='sdk.summary/passed/completed';
        assert.deepEqual(corrected.changes.shift(),['limit','sdk.ready','sdk.ready','',1]);
        assert.deepEqual(result,corrected);
        revised++;
      }else assert.deepEqual(result,expected);
    }catch(e){errors++;console.error(name,e.message.slice(0,1050))}
  }
  console.log('Reports compared',Object.keys(baseline).length,'updated SDK expectation',revised,'unexpected differences',errors);
  assert.equal(errors,0);
}
