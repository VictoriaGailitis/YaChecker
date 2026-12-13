// Single-use CLI for an admitted batch. No user-controlled command line arguments.
import '../src/env.ts';
import {Queue} from '../src/queue.ts';
import {readFile,writeFile,mkdir,copyFile,stat,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {join,resolve} from 'node:path';

const root=resolve(process.argv[2]);
const plan=JSON.parse(await readFile(join(root,'plan.json'),'utf8'));
const queue=new Queue(join(root,'state'));
if(!['local','fixture-adapter'].includes(plan.profile)||!['menu','paths','behavior','explore','start'].includes(plan.scope))
  throw Error('Invalid worker profile');
for(const id of plan.history||[]){
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid history');
  const text=await readFile(join(root,id+'.json'),'utf8'),r=JSON.parse(text);
  if(r.runId!==id||r.projectId!==plan.project||r.scope!==plan.scope||r.profile!==plan.profile)throw Error('History mismatch');
  queue.db.prepare("INSERT OR IGNORE INTO runs(id,project,job,state,stage,report) VALUES(?,?,?,'finished','done',?)")
    .run(id,r.projectId,JSON.stringify({profile:r.profile,scope:r.scope,runId:id}),text);
}
for(const [i,runId] of plan.ids.entries()){
  if(!/^[a-f0-9-]{36}$/.test(runId))throw Error('Invalid job id');
  let run=queue.get(runId);
  if(run?.state==='failed'){
    queue.db.prepare("DELETE FROM runs WHERE id=? AND state='failed'").run(runId);
    run=null;
  }
  if(!run){
    const src=join(root,i+'.zip'),dir=queue.dir(runId);
    if((await stat(src)).size>105_000_000)throw Error('Upload limit');
    const sha256=createHash('sha256').update(await readFile(src)).digest('hex');
    if(sha256!==plan.hashes[i])throw Error('Bad ZIP checksum');
    await mkdir(dir,{recursive:true});
    await copyFile(src,join(dir,'build.zip'));
    queue.push({runId,projectId:plan.project,profile:plan.profile,scope:plan.scope,
      fileName:'version-'+(i+1)+'.zip',sha256,queuedAt:Date.now(),startedAt:0,previousRunId:null});
  }
  do{await wait(150);run=queue.get(runId)}while(['queued','running'].includes(run.state));
  if(!run.report)throw Error('Worker failed');
  await writeFile(join(root,i+'.tmp'),JSON.stringify(run.report));
  await rename(join(root,i+'.tmp'),join(root,i+'.json'));
}
queue.db.close();
