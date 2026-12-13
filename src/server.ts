import { createServer, type IncomingMessage } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { Queue } from './queue.ts';
import { scannerVersion } from './scan.ts';
import { limits,brief,type Profile } from './model.ts';

const features={ml:process.argv.slice(2).includes('--ml')};
const port=Number(process.env.PORT??4173);
let origin='http://127.0.0.1:'+port;
const base=resolve(process.env.GAMECHECK_DATA||'.data');
const assets=new Map([['/', 'text/html'],['/app.js','text/javascript'],['/style.css','text/css'],['/badger.svg','image/svg+xml'],
  ['/coverage.html','text/html'],['/coverage.css','text/css'],['/coverage.js','text/javascript'],
  ['/coverage.json','application/json'],['/graph.css','text/css'],['/graph.js','text/javascript']]);
let queue:Queue;
let receiving=false;

async function upload(req:IncomingMessage){
  const headers=req.headers, type=headers['content-type']||'';
  const length=Number(headers['content-length']);
  if(!length||length>limits.upload+135_000_000+65536)throw Error('Не указан размер загрузки или он превышает 240 МБ');
  const chunks:Buffer[]=[];
  let total=0;
  for await(const chunk of req){
    total+=chunk.length;
    if(total>limits.upload+135_000_000+65536)throw Error('Слишком большой запрос');
    chunks.push(chunk);
  }
  const body=Buffer.concat(chunks);
  const form=await new Response(body,{headers:{'content-type':type}}).formData();
  const file=form.get('file');
  if(!(file instanceof File)||file.size>limits.upload||!file.size||!/\.zip$/i.test(file.name))throw Error('Выберите ZIP до 105 МБ');
  const media=form.get('publication');
  if(media!==null&&(!(media instanceof File)||!media.size||media.size>135_000_000||!/[.]zip$/i.test(media.name)))
    throw Error('Для материалов выберите ZIP до 135 МБ');
  const projectId=String(form.get('projectId')??'').trim().normalize();
  if(!projectId || projectId.length>80||/[\x00-\x1f/\\]/.test(projectId))throw Error('Укажите название проекта до 80 символов');
  const profile=String(form.get('profile')||'local') as Profile;
  if(!['local','trusted','fixture-adapter','yandex-dev'].includes(profile))throw Error('Неподдерживаемый профиль');
  const scope=form.get('scope')==='paths'?'paths':form.get('scope')==='behavior'?'behavior':form.get('scope')==='explore'?'explore':form.get('scope')==='start'?'start':'menu';
  const aiContext=form.get('aiContext')==='true'||undefined;
  if(aiContext&&!features.ml)throw Error('Анализ ML выключен. Запустите node src/server.ts --ml');
  const value=form.get('observationMs');
  if(value!==null&&!['3000','5000','10000'].includes(String(value)))throw Error('Выберите окно наблюдения 3, 5 или 10 секунд');
  const observationMs=value===null?undefined:Number(value);
  const previousRunId=String(form.get('previousRunId')||'')||null;
  if(previousRunId&&queue.get(previousRunId)?.projectId!==projectId)throw Error('Версия относится к другому проекту');
  const runId=randomUUID(), dir=queue.dir(runId);
  const bytes=new Uint8Array(await file.arrayBuffer());
  const sha256=createHash('sha256').update(bytes).digest('hex');
  await mkdir(dir);
  try{
    await writeFile(join(dir,'build.zip'),bytes,{flag:'wx'});
    let publicationFile;
    if(media instanceof File){
      const content=new Uint8Array(await media.arrayBuffer());
      await writeFile(join(dir,'publication.zip'),content,{flag:'wx'});
      publicationFile={name:media.name.slice(0,180),sha256:createHash('sha256').update(content).digest('hex')};
    }
    queue.push({publicationFile,aiContext,observationMs,projectId,profile,scope,previousRunId,runId,fileName:file.name.slice(0,180),sha256,
      startedAt:0,queuedAt:Date.now()});
  }catch(e){queue.cleanup(runId);throw e}
  return runId;
}

const server=createServer({requestTimeout:30000,headersTimeout:8000},async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  const json=(data:unknown,status=200)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(data));
  try{
    if(req.headers.host!==origin.slice(7)||(req.headers.origin&&req.headers.origin!==origin)||
      ['same-site','cross-site'].includes(req.headers['sec-fetch-site']||''))return json({error:'Запрещённый источник'},403);
    const path=new URL(req.url!,origin).pathname;
    if(req.method==='POST'&&path==='/runs'){
      if(receiving||queue.count()>=limits.maxRuns)return json({error:'Очередь занята. Повторите загрузку чуть позже.'},429);
      receiving=true;
      try{return json({runId:await upload(req)},202)}
      catch(e){return json({error:brief(e)},400)}
      finally{receiving=false}
    }
    if(req.method!=='GET')return json({error:'Недопустимый метод'},405);
    if(assets.has(path)){
      const file=path==='/badger.svg'?'../qa/game/assets/Hero.svg':'../public'+(path==='/'?'/index.html':path);
      const data=await readFile(new URL(file,import.meta.url));
      return res.writeHead(200,{'Content-Type':assets.get(path)+'; charset=utf-8'}).end(data);
    }
    const puzzle=path.match(/^\/examples\/(trail-[1-5]\.zip)$/);
    if(puzzle){
      const bytes=await readFile(new URL('../qa/puzzle/builds/'+puzzle[1],import.meta.url));
      return res.writeHead(200,{'Content-Type':'application/zip'}).end(bytes);
    }
    if(path==='/rules')return json((await import('./registry.ts')).registry);
    if(path==='/examples/metadata.json'){
      res.setHeader('Content-Disposition','attachment; filename="metadata.json"');
      return res.writeHead(200,{'Content-Type':'application/json'}).end(await readFile(new URL('../qa/publication/metadata.json',import.meta.url)));
    }
    const release=path.match(/^\/examples\/((?:release|media)-[1-4]|context-(?:broken|fixed|unclear|returned))\.zip$/);
    if(release){
      const bytes=await readFile(new URL('../qa/publication/builds/'+release[1]+'.zip',import.meta.url));
      return res.writeHead(200,{'Content-Type':'application/zip'}).end(bytes);
    }
    const example=path.match(/^\/examples\/(v[1-5]|audit[1-4]|paths-[1-5]|(?:behavior|explore)-(?:broken|fixed)|canvas-text-overflow|webgl-context-lost|(?:canvas|webgl)-fixed)\.zip$/);
    if(example){
      const bytes=await readFile(new URL('../qa/builds/'+example[1]+'.zip',import.meta.url));
      return res.writeHead(200,{'Content-Type':'application/zip'}).end(bytes);
    }
    if(path==='/runs'){
      const version=await scannerVersion().catch(()=>'');
      return json({runs:queue.list(),scheduling:queue.scheduling,features,modelAvailable:features.ml&&(await import('./context-model.ts')).available(),scannerReady:version.includes('/'),scannerVersion:version});
    }
    const project=path.match(/^\/projects\/([^/]+)\/runs$/);
    if(project)return json(queue.list(decodeURIComponent(project[1])));
    const match=path.match(/^\/runs\/([a-f0-9-]{36})(?:\/(report|screenshot|mobile|wide|promo-\d{1,2}|route-[dm]\d{1,2}|frame-[dm][12]))?$/);
    if(match){
      const run=queue.get(match[1]);
      if(run&&!match[2])return json(run);
      if(run?.report&&match[2]==='report'){
        res.setHeader('Content-Disposition','attachment; filename="report-'+run.runId+'.json"');
        return json(run.report);
      }
      if(run?.report&&match[2]?.startsWith('promo-')){
        const index=Number(match[2].slice(6));
        if(run.report.publication?.media[index]?.preview===index){
          const bytes=await readFile(queue.shot(run.runId)+'.promo-'+index+'.jpg');
          return res.writeHead(200,{'Content-Type':'image/jpeg'}).end(bytes);
        }
      }
      if(run?.report&&match[2]?.startsWith('route-')){
        const view=match[2][6]==='m'?'mobile':'desktop',id=Number(match[2].slice(7));
        if(run.report.runtime.maps?.some(g=>g.view===view&&g.nodes.some(n=>n.id===id))){
          const bytes=await readFile(queue.shot(run.runId)+'.route-'+view[0]+id+'.png');
          return res.writeHead(200,{'Content-Type':'image/png'}).end(bytes);
        }
      }
      if(run?.report?.runtime.study?.activity.rotation?.screenshot&&match[2]==='wide'){
        const bytes=await readFile(queue.shot(run.runId)+'.wide.png');
        return res.writeHead(200,{'Content-Type':'image/png'}).end(bytes);
      }
      if(run?.report&&match[2]?.startsWith('frame-')){
        const mobile=match[2][6]==='m',step=Number(match[2][7]);
        const l=run.report.runtime.layouts?.find(x=>x.view===(mobile?'mobile':'desktop'));
        if(l?.exploration?.steps.some(s=>s.frame===step)){
          const bytes=await readFile(queue.shot(run.runId)+(mobile?'.mobile.png':'')+'.step'+step+'.png');
          return res.writeHead(200,{'Content-Type':'image/png'}).end(bytes);
        }
      }
      if(run?.report&&((run.report.runtime.screenshot&&match[2]==='screenshot')||
        (match[2]==='mobile'&&run.report.runtime.layouts?.some(l=>l.view==='mobile'&&l.screenshot)))){
        const data=await readFile(queue.shot(run.runId)+(match[2]==='mobile'?'.mobile.png':''));
        return res.writeHead(200,{'Content-Type':'image/png'}).end(data);
      }
    }
    return json({error:'Не найдено'},404);
  }catch(e){console.error(brief(e));if(!res.headersSent)json({error:'Ошибка локального сервера'},500)}
});
server.listen(port,'127.0.0.1',()=>{
  const address=server.address();
  if(address&&typeof address!=='string')origin='http://127.0.0.1:'+address.port;
  queue=new Queue(base,features.ml);
  console.log('YaChecker '+origin);
  process.send?.(port===0?origin:'ready');
});
