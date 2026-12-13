import {publication} from './publication.ts';
import {emptyStudy} from './deep.ts';
import {engine} from './registry.ts';
import {mkdir} from 'node:fs/promises';
import { join } from 'node:path';
import { unpack } from './archive.ts';
import { scan } from './scan.ts';
import { blank,brief,type Job } from './model.ts';
import { analyze } from './static.ts';
import { observe } from './browser.ts';

process.on('disconnect',()=>process.exit(1));
process.once('message',async ({job,dir,shot,plan}:{job:Job;dir:string;shot:string;plan:import('./paths.ts').Plan})=>{
  const inputs=join(dir,'expanded');
  const root=join(inputs,'files'),media=join(inputs,'materials');
  const data=blank('Этап не запущен');
  const send=(stage:string)=>process.send?.({stage,data});
  try{
    await mkdir(inputs);
    data.archive=await unpack(join(dir,'build.zip'),root);
    const a=data.archive;
    if(a.blocked){
      data.scan.reason=data.runtime.reason=a.reason||'Распаковка остановлена';
    }else{
      const assets=job.publicationFile?await unpack(join(dir,'publication.zip'),media,true):undefined;
      send('scan');
      data.scan=job.profile==='local'?await scan(assets?inputs:root,a.paths.length+(assets?.paths.length||0)):
        {status:'skipped',reason:'Собственный тестовый билд. ClamAV отключён явно.'};
      if(data.scan.status!==(job.profile==='local'?'clean':'skipped'))data.runtime.reason=data.scan.reason;
      else{
        send('code');
        const study=job.scope==='behavior'?emptyStudy():undefined;
        const extra=study?await import('./deep-code.ts'):undefined;
        const graph=study&&extra?extra.graph(study.code):undefined;
        const context=job.aiContext?await import('./context.ts'):undefined;
        const collector=context?new context.ContextCollector():undefined;
        try{data.analysis=await analyze(root,a.paths,graph,collector)}
        catch(e){data.analysis={files:[],issues:[],limitations:[brief(e)]}}
        if(study&&extra){
          graph?.finish();
          if(data.analysis.limitations.length)study.code.limited=data.analysis.limitations[0];
          await extra.scanCode(study.code,root,data.analysis.files,a.paths).catch(e=>{
            study.code.semgrep.reason=study.code.retire.reason=brief(e);
          });
        }
        send('browser');
        data.runtime=await observe(job,root,a.paths,shot,study?.activity,plan);
        if(study&&extra){
          const events=data.runtime.events;
          study.requests=events.filter(e=>e.type==='blocked'&&e.url).map(e=>e.url!.split(/[?#]/)[0]);
          await extra.mapFrames(root,study.code,events);
          data.runtime.study={...study,...engine.run('behavior',study)};
        }
        if(assets){
          send('publication');
          try{data.publication=await publication(media,assets,shot)}
          catch(e){data.publication={media:[],durationMs:0,reason:brief(e)}}
        }
        if(collector&&context){
          send('context');
          data.context=await context.analyzeContext(collector,data.analysis,study?.activity);
        }
      }
    }
  }catch(e){
    data.runtime.executionState='interrupted';
    data.runtime.reason=brief(e);
  }
  process.send?.({stage:'done',data},()=>process.exit(0));
});
