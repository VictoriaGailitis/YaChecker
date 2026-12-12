import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import JSZip from 'jszip';
import {safePath,unpack} from '../src/archive.ts';
import {scanResult} from '../src/scan.ts';
import {diagnose,makeReport,updateMemory,type Memory} from '../src/report.ts';
import {blank,limits,type Job,type Observation} from '../src/model.ts';
import {inspect} from '../src/static.ts';

test('Код в комментариях, строках, JSON и присваивания функций не считаются вызовами',()=>{
  const html='<script type="application/json">{"x":"eval(1)"}</script>\n'+
    '<script>/* VK.Auth.login() */ const text="localStorage.clear()"; window.eval=undefined; custom.clear()</script>';
  assert.deepEqual(inspect('a.html',html),{issues:[],limitations:[]});
});
test('Координаты в inline, обработчики, модули и стабильность при сдвиге строк',()=>{
  const source='<button onclick="localStorage.clear()">X</button>\n<script type="module">\n  window.location.href="https://example.invalid/game?t=secret";\n</script>';
  const result=inspect('a.html',source);
  assert.deepEqual(result.issues.map(i=>i.location),['a.html:1:18','a.html:3:3']);
  assert.equal(result.issues[1].evidence.includes('secret'),false);
  assert.deepEqual(result.issues.map(i=>i.fingerprint),inspect('a.html','\n'+source).issues.map(i=>i.fingerprint));
  assert.equal(inspect('x.mjs','export const reset=()=>window.localStorage["clear"]()').issues[0].checkId,'js.storage_reset');
});

async function checkZip(bytes:Buffer){
  await mkdir('.test-data',{recursive:true});
  const dir=await mkdtemp(resolve('.test-data/unpack-'));
  try{
    await writeFile(join(dir,'file.zip'),bytes);
    return await unpack(join(dir,'file.zip'),join(dir,'files'));
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:5})}
}
async function fixture(names:string[]){
  const zip=new JSZip();
  for(const name of names)zip.file(name,'demo',{createFolders:false});
  return zip.generateAsync({type:'nodebuffer'});
}

test('Безопасные пути на Windows и POSIX',()=>{
  for(const path of ['../file','a/../../b','file\\a','a//b','C:/foo','/abs','./b','Nul.txt','x:y','file.','COM1','a/ '])
    assert.throws(()=>safePath(path,'tmp'),path);
  assert.ok(safePath('img/hero.svg','tmp').endsWith('hero.svg'));
});
test('Коллизии имён, смешение файлов и каталогов, выход пути, символьные ссылки',async()=>{
  for(const names of [['a','A'],['café','cafe\u0301'],['a','a/test'],['../outside']]){
    const result=await checkZip(await fixture(names));
    assert.equal(result.blocked,true);
    assert.equal(result.issues[0].checkId,'archive.invalid');
  }
  const z=new JSZip().file('link','destination',{unixPermissions:0o120777});
  assert.match((await checkZip(await z.generateAsync({type:'nodebuffer',platform:'UNIX'}))).reason!,/Ссылка/);
});
test('Повреждение, CRC и количество записей',async()=>{
  const zip=await fixture(['index.html']);
  assert.equal((await checkZip(zip.subarray(0,15))).blocked,true);
  zip[zip.indexOf('demo')]=0;
  assert.match((await checkZip(zip)).reason!,/CRC/);
  const names=Array.from({length:limits.entries+1},(_,i)=>String(i));
  assert.match((await checkZip(await fixture(names))).reason!,/2500/);
});
test('100 000 000 байт проходят, 100 000 001 блокируются',async()=>{
  const allowed=await checkZip(await readFile('qa/builds/bytes-100000000.zip'));
  assert.equal(allowed.bytes,100000000);
  assert.equal(allowed.issues.length,0);
  const large=await checkZip(await readFile('qa/builds/bytes-100000001.zip'));
  assert.equal(large.blocked,true);
  assert.equal(large.issues[0].checkId,'archive.size');
  assert.ok(large.bytes<=limits.bytes);
});
test('Различаем результаты ClamAV, включая неполную проверку',()=>{
  const version='ClamAV 1.4/123/date';
  const summary='Known viruses: 3628212\nScanned files: 4\nInfected files: 0';
  assert.equal(scanResult(0,summary,version,'',4).status,'clean');
  assert.equal(scanResult(0,summary,version,'',5).status,'error');
  assert.equal(scanResult(0,'',version).status,'error');
  assert.equal(scanResult(1,'unit: Heuristics.Limits.Exceeded.MaxFileSize FOUND',version).status,'error');
  assert.equal(scanResult(1,'C:\\files\\assets\\demo.bin: GameCheck.Unit.UNOFFICIAL FOUND',version,'C:\\files').file,'assets/demo.bin');
  assert.equal(scanResult(1,'unit: test FOUND',version).status,'detected');
  assert.equal(scanResult(0,'WARNING: test',version).status,'error');
  assert.equal(scanResult(2,'',version).status,'error');
  assert.equal(scanResult(0,'','ClamAV 1.4').status,'error');
});
function data(events:Observation[]){
  const state=blank('');
  state.archive={entries:1,bytes:50,paths:['index.html'],hasIndex:true,issues:[],executionState:'completed'};
  state.runtime={executionState:'completed',events,reached:true,anchor:'menu',windowMs:1700};
  return state;
}
test('Сетевой сбой и HTTP 503 видны отдельно от блокировки стенда',()=>{
  const result=diagnose(data([{type:'http',status:503,url:'/a',atMs:1},{type:'transport',url:'/b',reason:'offline',atMs:3},
    {type:'blocked',url:'https://example.invalid/',atMs:2}]));
  assert.deepEqual(result.issues.map(i=>i.checkId),['resource.http','resource.transport']);
  assert.match(result.issues[1].evidence,/offline/);
  assert.equal(diagnose(data([{type:'blocked',atMs:0}])).checks[1].status,'inconclusive');
});
test('Дубли Promise из двух каналов, разные функции и настоящие повторы',()=>{
  const a:Observation={type:'exception',message:'Bad',stack:'Error: Bad\n at f (/game.js:1:24)',atMs:20};
  const b={...a,stack:'Error: Bad\n at g (/game.js:2:1)'};
  const result=diagnose(data([a,a,b,{...b,type:'rejection'}]));
  assert.equal(result.issues.length,2);
  assert.equal(result.issues[0].count,2);
  assert.equal(result.issues[1].checkId,'js.unhandled_rejection');
});
test('Успех другого элемента и пропуск не закрывают 404, HTTP 500 не создаёт новую причину',()=>{
  const job:Job={runId:'a',projectId:'game',fileName:'a.zip',scope:'menu',profile:'trusted',previousRunId:null,queuedAt:0,startedAt:0,sha256:''};
  const mem=new Map<string,Memory>();
  const event:Observation={type:'http',url:'/a',target:'img#hero[src]',status:404,atMs:0};
  updateMemory(mem,makeReport(job,data([event]),mem,false));
  const delta=(e:Observation,reached=true)=>{
    const d=data([e]);d.runtime.reached=reached;
    return makeReport(job,d,mem,true).changes[0].change;
  };
  assert.equal(delta({...event,status:500}),'persistent');
  assert.equal(delta({...event,status:200,target:'img#second[src]'}),'unknown');
  assert.equal(delta({...event,status:200},false),'unknown');
  assert.equal(delta({...event,url:'/b',status:200}),'resolved');
});
test('Один тег, успешная загрузка и таймаут не доказывают Game Ready',()=>{
  const d=data([{type:'http',url:'/sdk.js',status:200,atMs:0}]);
  d.runtime.sdkTag=true;
  const sdk=diagnose(d).checks[3];
  assert.equal(sdk.status,'inconclusive');
  assert.equal(sdk.executionState,'timed_out');
  assert.equal(diagnose(d).issues.length,0);
});
