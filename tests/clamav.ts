// Requires the portable Windows install and a running GameCheck server on localhost.
// Adds an exact match for a disposable random file. No malware or OS settings involved.
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import type {Report} from '../src/model.ts';

const api='http://127.0.0.1:'+Number(process.env.PORT||4173)+'/runs';
const project='Медоеды! · ClamAV';
const original=await readFile('qa/builds/01-good.zip');
const marker=randomBytes(1024);
const digest=createHash('sha256').update(marker).digest('hex');
const file='assets/gamecheck-marker.bin';
const signature='GameCheck.Harmless.IntegrationTest';
const db=new URL('../.cache/clamav/database/gamecheck-'+randomUUID()+'.hsb',import.meta.url);
const zip=await JSZip.loadAsync(original);
zip.file(file,marker,{createFolders:false});
const marked=await zip.generateAsync({type:'nodebuffer'});
const state=await (await fetch(api)).json();
assert.ok(state.scannerReady,'Start GameCheck with the portable ClamAV installation and updated databases');
assert.ok(!state.runs.some((r:{state:string})=>['running','queued'].includes(r.state)),'Wait for the queue to drain');
await mkdir('reports',{recursive:true});

async function submit(name:string,bytes:Buffer){
  const form=new FormData();
  form.set('projectId',project);
  form.set('profile','local');
  form.set('scope','menu');
  form.set('file',new Blob([new Uint8Array(bytes)]),name+'.zip');
  const response=await fetch(api,{method:'POST',body:form});
  assert.equal(response.status,202);
  const {runId}=await response.json();
  const stages=new Set<string>();
  const path=api+'/'+runId;
  for(let i=0;i<500;i++){
    const job=await (await fetch(path)).json();
    assert.notEqual(job.state,'failed',job.reason);
    stages.add(job.stage);
    if(job.report){
      const report:Report=await (await fetch(path+'/report')).json();
      assert.deepEqual(report,job.report);
      console.log(name,runId,[...stages],report.scan,report.runtime.executionState,report.durationMs);
      await writeFile('reports/'+name+'.json',JSON.stringify(report,null,2)+'\n');
      assert.equal(report.profile,'local');
      assert.ok(stages.has('scan'));
      assert.ok(report.scan.signatures && report.scan.signatures>1);
      assert.equal(report.scan.files,report.archive.paths.length);
      if(bytes===marked){
        assert.equal(report.scan.exitCode,1);
        assert.equal(report.scan.status,'detected');
        assert.equal(report.scan.file,file);
        assert.ok(report.scan.signature?.startsWith(signature));
        assert.equal(report.scan.infected,1);
        assert.ok(!stages.has('browser'));
        assert.equal(report.runtime.executionState,'skipped');
        assert.equal(report.runtime.events.length,0);
        assert.equal(report.runtime.browser,undefined);
        assert.equal((await fetch(path+'/screenshot')).status,404);
        assert.equal(report.active,1);
        assert.ok(report.changes.some(c=>c.issue.checkId==='security.clamav'));
        assert.ok(report.checks.slice(1).every(c=>c.executionState==='skipped'&&c.status==='inconclusive'));
      }else{
        assert.equal(report.scan.status,'clean');
        assert.equal(report.scan.exitCode,0);
        assert.equal(report.scan.infected,0);
        assert.equal(report.runtime.executionState,'completed');
        assert.ok(stages.has('browser'));
        assert.ok(report.runtime.browser);
        assert.equal((await fetch(path+'/screenshot')).status,200);
        assert.equal(report.active,0);
      }
      return report;
    }
    await wait(200);
  }
  throw Error('GameCheck timeout');
}

const baseline=await submit('av-clean',original);
await writeFile(db,digest+':'+marker.length+':'+signature+'\n',{flag:'wx'});
try{
  const blocked=await submit('av-marker',marked);
  assert.equal(blocked.previousRunId,baseline.runId);
  assert.equal(blocked.scan.signatures,baseline.scan.signatures!+1);
  // Keep the same databases during the retest. Only the build has changed.
  const fixed=await submit('av-fixed',original);
  assert.equal(fixed.scan.signatures,blocked.scan.signatures);
  assert.equal(fixed.previousRunId,blocked.runId);
  assert.equal(fixed.sha256,baseline.sha256);
  assert.ok(fixed.changes.some(c=>c.issue.checkId==='security.clamav'&&c.change==='resolved'));
}finally{
  await unlink(db);
}
console.log('ClamAV integration OK. Temporary signature removed.');
