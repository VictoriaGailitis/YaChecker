import type {Plan,Route} from './paths.ts';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';
import { mkdirSync,rmSync,readdirSync } from 'node:fs';
import { makeReport,updateMemory,type Memory } from './report.ts';
import { blank,brief,limits,type Data,type Job,type Report } from './model.ts';

import {ProjectTurns} from './scheduling.ts';

export class Queue{
  readonly scheduling=process.env.GAMECHECK_QUEUE==='projects'?'projects':'fifo';
  private turns=new ProjectTurns();
  db:DatabaseSync;
  base:string;
  busy=false;
  ml:boolean;
  constructor(base:string,ml=false){
    this.ml=ml;
    this.base=base;
    mkdirSync(join(base,'jobs'),{recursive:true});
    mkdirSync(join(base,'shots'),{recursive:true});
    this.db=new DatabaseSync(join(base,'runs.sqlite'));
    this.db.exec("CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,project TEXT,job TEXT,state TEXT,stage TEXT,report TEXT,reason TEXT); CREATE INDEX IF NOT EXISTS project_history ON runs(project)");
    this.db.exec("UPDATE runs SET state='failed',reason='Проверка прервана перезапуском сервера' WHERE state='running'");
    for(const dir of readdirSync(join(base,'jobs'))){
      if(/^[a-f0-9-]{36}$/.test(dir)&&this.get(dir)?.state!=='queued')this.cleanup(dir);
    }
    this.next();
  }
  cleanup(id:string){
    try{rmSync(this.dir(id),{recursive:true,force:true,maxRetries:3})}
    catch(e){console.warn('Очистка',id,brief(e))}
  }
  dir(id:string){return join(this.base,'jobs',id)}
  shot(id:string){return join(this.base,'shots',id+'.png')}
  get(id:string){
    const row=this.db.prepare('SELECT * FROM runs WHERE id=?').get(id);
    if(!row)return null;
    return {...JSON.parse(String(row.job)) as Job,state:String(row.state),stage:String(row.stage),
      report:row.report?JSON.parse(String(row.report)) as Report:null,reason:row.reason};
  }
  list(project?:string){
    return this.db.prepare("SELECT job,state,stage,json_extract(report,'$.active') AS active, EXISTS(SELECT 1 FROM json_each(report,'$.extraChecks') WHERE json_extract(value,'$.status')='inconclusive') OR EXISTS(SELECT 1 FROM json_each(report,'$.checks') WHERE json_extract(value,'$.status')='inconclusive') AS limited FROM runs "+
      (project?'WHERE project=? ':'')+"ORDER BY rowid DESC LIMIT 150").all(...(project?[project]:[]))
      .map(({job,...row})=>({...JSON.parse(String(job)),...row}));
  }
  count(){return Number(this.db.prepare("SELECT count(*) AS n FROM runs WHERE state IN ('queued','running')").get()!.n)}
  push(job:Job){
    this.db.prepare("INSERT INTO runs(id,project,job,state,stage) VALUES (?,?,?,'queued','queue')").run(job.runId,job.projectId,JSON.stringify(job));
    this.next();
  }
  next(){
    if(this.busy)return;
    const sql="SELECT project,job FROM runs WHERE state='queued' ORDER BY rowid";
    const row=this.scheduling==='projects'
      ?this.turns.pick(this.db.prepare(sql).all() as {project:string;job:string}[])
      :this.db.prepare(sql+' LIMIT 1').get();
    if(!row)return;
    const job:Job=JSON.parse(String(row.job));
    this.busy=true;
    void this.run(job).catch(e=>{
      this.db.prepare("UPDATE runs SET state='failed',reason=? WHERE id=?").run(brief(e),job.runId);
    }).finally(()=>{
      this.cleanup(job.runId);
      this.busy=false;
      this.next();
    });
  }
  async run(job:Job){
    const id=job.runId;
    if(job.aiContext&&!this.ml)throw Error('Для продолжения проверки с ML запустите node src/server.ts --ml и отправьте ZIP повторно.');
    job.startedAt=Date.now();
    const history=new Map<string,Memory>();
    let last:string|null=null;
    const plan:Plan={prior:[],previous:[]};
    for(const row of this.db.prepare("SELECT report FROM runs WHERE project=? AND state='finished' AND json_extract(job,'$.profile')=? AND json_extract(job,'$.scope')=? ORDER BY rowid")
      .iterate(job.projectId,job.profile,job.scope)){
      const past=JSON.parse(String(row.report)) as Report;
      updateMemory(history,past);
      last=past.runId;
      if(past.runtime.maps)plan.previous=past.runtime.maps.flatMap(g=>g.edges.map(({view,keys,labels,anchors,destination,frame})=>
        ({route:{view,keys,labels,anchors,destination,frame},runId:past.runId})));
    }
    job.previousRunId=last;
    if(job.scope==='paths'){
      const seen=new Set<string>();
      for(const row of [...history.values()].sort((a,b)=>Number(a.closed)-Number(b.closed))){
        const route:Route|undefined=row.issue.route;
        if(!route)continue;
        const key=route.view+'/'+route.keys.join('/');
        if(seen.has(key))continue;
        seen.add(key);
        plan.prior.push({route,runId:row.runId});
      }
    }
    this.db.prepare("UPDATE runs SET state='running',stage='archive',job=? WHERE id=?").run(JSON.stringify(job),id);
    let data=blank('Прервано до завершения распаковки'),stage='archive',timedOut=false;
    const child=fork(fileURLToPath(new URL('./worker.ts',import.meta.url)),[],{
      execArgv:['--max-old-space-size=384'],stdio:['ignore','inherit','inherit','ipc']
    });
    const deadline=setTimeout(()=>{timedOut=true;child.kill('SIGKILL')},limits.workerMs+2*Math.max(0,(job.observationMs??limits.observeMs)-limits.observeMs)+(job.publicationFile?45000:0)+(job.aiContext?55000:0));
    try{
      await new Promise<void>((ok,fail)=>{
        child.once('error',fail);
        child.on('message',(m:{stage:string;data:Data})=>{
          stage=m.stage;
          data=m.data;
          this.db.prepare('UPDATE runs SET stage=? WHERE id=?').run(stage,id);
        });
        child.once('exit',()=>ok());
        child.send({job,dir:this.dir(id),shot:this.shot(id),plan});
      });
    }finally{clearTimeout(deadline)}
    if(stage!=='done'){
      const reason=timedOut?'Превышено время задания':'Рабочий процесс прерван';
      if(stage==='archive')Object.assign(data.archive,{executionState:timedOut?'timed_out':'interrupted',reason});
      if(stage==='scan')data.scan={status:'error',reason};
      if(stage==='publication'||stage==='context'){
        if(stage==='publication')data.publication={reason,media:[],durationMs:0};
        else data.context={reason,rows:[],model:'T-Decision',durationMs:0};
      }else data.runtime={executionState:stage==='browser'?(timedOut?'timed_out':'interrupted'):'skipped',events:[],reason};
    }
    const report=makeReport(job,data,history,!!last);
    this.db.prepare("UPDATE runs SET state='finished',stage='done',report=? WHERE id=?").run(JSON.stringify(report),id);
  }
}
