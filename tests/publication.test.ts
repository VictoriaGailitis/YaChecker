import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import JSZip from 'jszip';
import {engine} from '../src/registry.ts';
import {publication,type Media,type Publication} from '../src/publication.ts';
import {ContextCollector,type Context} from '../src/context.ts';
import {collectCode} from '../src/static.ts';
import {unpack} from '../src/archive.ts';
import {makeReport,updateMemory,type Memory} from '../src/report.ts';
import {blank,type Job} from '../src/model.ts';

const sample=JSON.parse(await readFile('qa/publication/metadata.json','utf8'));
const pub=(manifest=structuredClone(sample),media:Media[]=[]):Publication=>({manifest,media,durationMs:0});
const problems=(p:Publication)=>engine.run('publication',p).issues.filter(c=>!c.review).map(c=>c.checkId);
const visual={edges:4,bars:false,bits:'0'.repeat(64)};
const cover=(width:number):Media=>({slot:'cover',role:'cover',file:'cover.png',height:470,width,format:'png',visual});
test('Поля карточки проверяются отдельно для каждого языка и на границах длины',()=>{
  const m=structuredClone(sample);
  m.texts.ru={title:'А'+'я'.repeat(49),about:'а'.repeat(100),howTo:'о'.repeat(1000),seo:'я'.repeat(160),short:'ш'.repeat(70)};
  assert.deepEqual(problems(pub(m)),[]);
  m.texts.ru.seo+='а';m.texts.ru.title+='я';m.texts.ru.about='';m.languages.push('de');
  m.tags=Array(21).fill('a');m.rating='9+';m.keywords='Слово';m.platforms=['desktop','mobile'];
  assert.deepEqual(problems(pub(m)).sort(),['about','catalog','catalog','locales','rating','seo','title'].map(i=>'publication.'+i));
});
test('Изображения проверяются по декодированным данным, похожесть требует ручного решения',()=>{
  const a:Media={slot:'desktop[0]',role:'desktop',file:'a.jpg',width:1280,height:720,format:'jpeg',hash:'a',visual};
  const b:Media={...a,file:'b.png',slot:'desktop[1]',format:'png',rgb:false};
  const result=engine.run('publication',pub(undefined,[a,b,cover(799)]));
  assert.deepEqual(result.issues.filter(c=>!c.review).map(c=>c.checkId),['publication.cover','publication.screens']);
  assert.ok(result.issues.some(c=>c.checkId==='publication.duplicates'&&c.review));
  for(const item of result.issues)assert.ok(item.target&&item.evidence&&item.fix&&item.verify&&item.location);
});
test('MP4 на границах и неподвижная выборка дают разные статусы',()=>{
  const m:Media={role:'video',slot:'video',file:'game.mp4',width:1280,height:720,format:'mp4',bytes:100000000,
    video:{duration:28,codec:'h264',frozen:true}};
  assert.deepEqual(problems(pub(undefined,[m])),[]);
  assert.ok(engine.run('publication',pub(undefined,[m])).issues.find(c=>c.checkId==='publication.motion')?.review);
  for(const changed of [{bytes:100000001},{video:{duration:28.1,codec:'h264'}},{width:720},{height:360}])
    assert.deepEqual(problems(pub(undefined,[{...m,...changed}])),['publication.video']);
});
test('Распаковка материалов без index.html, повреждённый JSON, файл вне комплекта и ложное расширение',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'gamecheck-promo-'));
  try{
    const bad=join(dir,'bad.zip');
    await writeFile(bad,await new JSZip().file('metadata.json','{').generateAsync({type:'nodebuffer'}));
    const root=join(dir,'bad');
    const archive=await unpack(bad,root,true);
    assert.ok(archive.fullyRead&&!archive.blocked);
    assert.deepEqual(problems(await publication(root,archive,join(dir,'shot'))),['publication.manifest']);
    const good=join(dir,'good.zip'),files=join(dir,'files');
    const zip=new JSZip().file('metadata.json',JSON.stringify({...sample,assets:{cover:'fake.png',icon:'../bad.zip'}})).file('fake.png','x');
    await writeFile(good,await zip.generateAsync({type:'nodebuffer'}));
    const parsed=await publication(files,await unpack(good,files,true),join(dir,'shot'));
    assert.ok(parsed.media.find(m=>m.role==='icon')?.missing);
    assert.ok(parsed.media.find(m=>m.role==='cover')?.error);
    assert.ok(problems(parsed).includes('publication.decode'));
    await writeFile(bad,await new JSZip().file('../escaped','no',{createFolders:false}).generateAsync({type:'nodebuffer'}));
    assert.ok((await unpack(bad,join(dir,'escape'),true)).blocked);
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:2})}
});
test('Пропущенный комплект и ошибка декодера не закрывают дефект обложки',()=>{
  const memory=new Map<string,Memory>();
  const job:Job={projectId:'test',profile:'trusted',scope:'menu',fileName:'game.zip',runId:'test',previousRunId:null,sha256:'',queuedAt:0,startedAt:0};
  function current(publication?:Publication){
    const data=blank('Нет браузера');
    if(publication)data.publication=publication;
    const report=makeReport(job,data,memory,memory.size>0);
    updateMemory(memory,report);
    return report.changes.find(c=>c.issue.checkId==='publication.cover')?.change;
  }
  assert.equal(current(pub(undefined,[cover(640)])),'first');
  assert.equal(current(),'unknown');
  assert.equal(current(pub(undefined,[{slot:'cover',role:'cover',file:'cover.png',error:'ошибка'}])),'unknown');
  assert.equal(current(pub(undefined,[cover(800)])),'resolved');
  assert.equal(current(pub(undefined,[cover(640)])),'returned');
});
test('Ошибка FFprobe и пропуск OCR ограничивают только зависимые проверки',()=>{
  const data=blank('Нет браузера');
  data.publication=pub(undefined,[{...cover(800),ocrError:'Нет OCR'},
    {role:'video',slot:'video',file:'game.mp4',unavailable:'Нет FFprobe'}]);
  const job:Job={projectId:'test',profile:'trusted',scope:'menu',fileName:'game.zip',runId:'test',previousRunId:null,sha256:'',queuedAt:0,startedAt:0};
  const report=makeReport(job,data,new Map(),false);
  assert.ok(report.ruleResults&&report.extraChecks);
  const rules=report.ruleResults;
  const rule=(name:string)=>rules.find(r=>r.checkId==='publication.'+name)!;
  for(const name of ['cover','rating','manifest'])assert.equal(rule(name).status,'passed');
  assert.equal(rule('video').status,'inconclusive');
  assert.match(rule('video').reason!,/FFprobe/);
  assert.match(rule('ocr').reason!,/OCR/);
  assert.equal(report.extraChecks.find(c=>c.group==='publication')?.status,'inconclusive');
});
test('Слишком глубокий JSON ограничивает проверку до передачи отчёта',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'gamecheck-depth-'));
  try{
    const path=join(dir,'metadata.zip'),root=join(dir,'media');
    await writeFile(path,await new JSZip().file('metadata.json','{"extra":'+'['.repeat(8000)+']'.repeat(8000)+'}').generateAsync({type:'nodebuffer'}));
    const data=await publication(root,await unpack(path,root,true),join(dir,'shot'));
    assert.match(data.reason||'',/вложенности/);
    assert.equal(data.manifest,undefined);
  }finally{await rm(dir,{recursive:true,force:true})}
});
test('Acorn ограничивает вход модели, сохраняет точную позицию и не выполняет код',()=>{
  const c=new ContextCollector();
  const warnings=collectCode('index.html','<script>\nlocalStorage.clear();\n'+('location.assign("https://example.invalid/");'.repeat(12))+'</script>',()=>{},undefined,c);
  assert.deepEqual(warnings,[]);assert.equal(c.items.length,6);assert.ok(c.limited);
  assert.equal(c.items[0].location,'index.html:2:1');
  assert.ok(c.items.every(t=>t.code.length<=840));
});
test('Ответ модели не становится доказанной проблемой, конфликт с браузером явно отмечается',()=>{
  const output:Context={model:'test',durationMs:1,rows:[
    {kind:'storage',file:'game.js',location:'game.js:1:1',target:'one',api:'localStorage.clear',choice:'safe',observation:'reset'},
    {kind:'audio',file:'game.js',location:'game.js:2:1',target:'two',api:'music.play',choice:'risk'}
  ]};
  const result=engine.run('context',output);
  assert.match(result.runs.find(r=>r.checkId==='context.storage')?.reason||'',/сброс/);
  assert.equal(result.issues.length,1);
  assert.ok(result.issues[0].review);
});
