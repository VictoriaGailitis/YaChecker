import {decide} from '../../src/context-model.ts';
import {readFile,writeFile} from 'node:fs/promises';
import {artifact,model,prepare,publish} from './score.mjs';
import assert from 'node:assert/strict';
const experiment=prepare(),{hash,rows}=experiment;
const data=process.argv.includes('--resume')?JSON.parse(await readFile(artifact,'utf8')):{model,hash,batches:[]};
assert.equal(data.hash,hash);
assert.equal(data.model,model);
const done=data.batches.flatMap(b=>b.answers).length;
for(let index=done;index<rows.length;index+=6){
  const batch=rows.slice(index,index+6),start=Date.now();
  const answers=await decide(batch.map(row=>row.input));
  assert.ok(answers.every(a=>a.choice&&a.tokens>0),'Не все ответы получены');
  data.batches.push({ms:Date.now()-start,answers:answers.map((a,i)=>({id:batch[i].id,...a}))});
  await writeFile(artifact,JSON.stringify(data,null,2)+'\n');
  console.log(index+batch.length,'/',rows.length,Date.now()-start,'ms');
}
await publish(experiment,data);
