const fs=require('node:fs');
const fsp=fs.promises;
const path=require('node:path');
const http=require('node:http');
const {createHash,randomBytes}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const zipLib=()=>fs.existsSync(path.join(__dirname,'jszip.cjs'))?require('./jszip.cjs'):require('jszip');
const digest=data=>createHash('sha256').update(data).digest('hex');
const scopes={menu:'Открыть игру',start:'Начать игру',explore:'Исследовать игру',behavior:'Поведение и код',paths:'Карта путей'};
const stages={queue:'Ожидание в очереди',archive:'Проверка ZIP',scan:'Сканирование ClamAV',code:'Анализ кода',browser:'Запуск Chromium',done:'Загрузка отчёта'};
const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const legal=/\.(?:html?|css|js|mjs|cjs|wasm|data|mem|map|json|xml|atlas|fnt|ttf|otf|woff2?|png|jpe?g|gif|svg|webp|avif|ico|bmp|mp[34]|ogg|oga|webm|opus|wav|m4a|aac|glb|gltf|bin|glsl|frag|vert|ktx2?|br|gz)$/i;
const ignored=/^(?:\.|node_modules$|(?:secrets?|credentials?|package(?:-lock)?|tsconfig|jsconfig|report(?:-.+)?)\.json$)/i;
function inside(root,target){
  const relative=path.relative(root,target);
  return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);
}
async function safeRoot(workspace,folder){
  const root=path.resolve(workspace);
  if(!inside(root,folder))throw Error('Выберите папку внутри проекта.');
  let current=root;
  for(const part of path.relative(root,folder).split(path.sep)){
    current=path.join(current,part);
    const info=await fsp.lstat(current);
    if(info.isSymbolicLink()||!info.isDirectory())throw Error('Выберите локальную папку без ссылок.');
  }
  if(!inside(await fsp.realpath(root),await fsp.realpath(folder)))throw Error('Папка находится вне проекта.');
  return path.resolve(folder);
}
async function inventory(workspace,folder){
  const root=await safeRoot(workspace,folder),files=[],skipped=[];
  let bytes=0,entries=0;
  async function walk(dir,key,depth){
    if(depth>32)throw Error('Слишком много вложенных каталогов.');
    for(const name of (await fsp.readdir(dir)).sort()){
      const rel=key+name,target=path.join(dir,name);
      if(++entries>2500||rel.length>512)throw Error('Превышен лимит на длину пути или число записей.');
      if(ignored.test(name)){skipped.push(rel);continue}
      if(/[\x00-\x1f\\:\u202a-\u202e\u2066-\u2069]/.test(name))throw Error('Подозрительное имя файла в сборке.');
      const s=await fsp.lstat(target);
      if(s.isSymbolicLink())throw Error('Уберите ссылку из сборки · '+rel);
      if(s.isDirectory()){await walk(target,rel+'/',depth+1);continue}
      if(!s.isFile()||s.nlink!==1)throw Error('Нужны обычные файлы без ссылок · '+rel);
      if(!legal.test(name)){skipped.push(rel);continue}
      if((bytes+=s.size)>100000000)throw Error('Размер распакованной игры превышает 100 МБ.');
      files.push({rel,size:s.size});
    }
  }
  await walk(root,'',0);
  if(!files.some(f=>f.rel==='index.html'))throw Error('Укажите готовую сборку с index.html в корне.');
  return {workspace,root,bytes,files,skipped};
}
async function snapshot(plan,pack=false){
  const now=await inventory(plan.workspace,plan.root);
  if(JSON.stringify(now.files)!==JSON.stringify(plan.files))throw Error('Состав игры изменился. Повторите выбор папки.');
  const zip=pack?new (zipLib())():undefined;
  const hashes=Object.create(null);
  for(const {rel,size} of plan.files){
    const file=path.join(plan.root,rel);
    if(!inside(await fsp.realpath(plan.root),await fsp.realpath(file)))throw Error('Файл вне сборки.');
    const handle=await fsp.open(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    try{
      const s=await handle.stat();
      if(!s.isFile()||s.nlink!==1||s.size!==size)throw Error('Файл изменился при чтении.');
      const bytes=Buffer.alloc(size);
      for(let start=0;start<size;){
        const {bytesRead}=await handle.read(bytes,start,size-start,start);
        if(!bytesRead)throw Error('Файл изменился при чтении.');
        start+=bytesRead;
      }
      hashes[rel]=digest(bytes);
      zip?.file(rel,bytes,{date:new Date('2026-01-01T00:00:00Z'),createFolders:false});
    }finally{await handle.close()}
  }
  const sourceHash=digest(JSON.stringify(hashes));
  if(!zip)return {sourceHash};
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'STORE'});
  if(bytes.length>105000000)throw Error('ZIP больше 105 МБ.');
  return {sourceHash,bytes,sha256:digest(bytes)};
}

function request(port,url,signal,body,headers={}){
  return new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port,path:url,method:body?'POST':'GET',headers,signal,agent:false},res=>{
      const chunks=[];let bytes=0;
      res.on('error',reject);
      res.on('data',chunk=>{
        if((bytes+=chunk.length)>20*1024*1024){res.destroy(Error('Слишком большой ответ YaChecker.'));return}
        chunks.push(chunk);
      });
      res.on('end',()=>{
        const raw=Buffer.concat(chunks);
        if(res.statusCode!==200&&res.statusCode!==202){
          let message;
          try{message=JSON.parse(raw).error}catch{}
          return reject(Error('YaChecker HTTP '+res.statusCode+' · '+String(message||'Проверьте сервер.').slice(0,200)));
        }
        resolve({raw,type:res.headers['content-type']||''});
      });
    });
    req.on('error',err=>reject(err.code==='ECONNREFUSED'?Error('Запустите YaChecker на 127.0.0.1:'+port):err));
    req.setTimeout(30000,()=>req.destroy(Error('Сервер не ответил вовремя.')));
    if(body)for(const part of body)req.write(part);
    req.end();
  });
}
function localApi(port=4173){
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Неверный порт.');
  return {
    async submit(game,projectId,scope,signal){
      if(!Object.hasOwn(scopes,scope)||!projectId.trim()||projectId.length>80||/[\x00-\x1f/\\]/.test(projectId))throw Error('Проверьте проект и сценарий.');
      const boundary='gc'+randomBytes(16).toString('hex');
      const parts=[];
      for(const [name,value] of Object.entries({projectId,scope,profile:'local'})){
        parts.push(Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="'+name+'"\r\n\r\n'+value+'\r\n'));
      }
      parts.push(Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="game.zip"\r\nContent-Type: application/zip\r\n\r\n'),
        game.bytes,Buffer.from('\r\n--'+boundary+'--\r\n'));
      const {raw}=await request(port,'/runs',signal,parts,{'Content-Type':'multipart/form-data; boundary='+boundary,'Content-Length':parts.reduce((n,p)=>n+p.length,0)});
      const {runId}=JSON.parse(raw);
      if(!validId(runId))throw Error('Сервер не вернул идентификатор запуска.');
      return {runId,projectId,scope,sha256:game.sha256,sourceHash:game.sourceHash};
    },
    async report(job,progress=()=>{},signal){
      if(!validId(job.runId))throw Error('Неверный номер запуска.');
      const start=Date.now();
      while(Date.now()-start<15*60000){
        const {raw}=await request(port,'/runs/'+job.runId,signal);
        const row=JSON.parse(raw);
        if(row.state==='failed')throw Error('Проверка прервана на сервере.');
        progress(stages[row.stage]||'Проверка');
        if(row.state==='finished'){
          const r=row.report;
          if(r?.runId!==job.runId||r.sha256!==job.sha256||r.profile!=='local'||r.projectId!==job.projectId||r.scope!==job.scope)
            throw Error('Отчёт не совпадает с отправленной версией.');
          return r;
        }
        if(!['queued','running'].includes(row.state))throw Error('Некорректный ответ сервера.');
        await delay(900,undefined,{signal});
      }
      throw Error('Время ожидания истекло. Откройте запуск из истории.');
    },
    async frame(runId,name,signal){
      if(!validId(runId)||!/^(?:mobile|wide|screenshot|route-[dm]\d{1,2}|frame-[dm][12])$/.test(name))throw Error('Неверный кадр.');
      const {raw,type}=await request(port,'/runs/'+runId+'/'+name,signal);
      if(!type.startsWith('image/png')||raw.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Неверный формат снимка.');
      return raw;
    }
  };
}
module.exports={inventory,snapshot,localApi,inside,scopes};
