import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import {open,readFile,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {type Archive} from './model.ts';

export const roles=['icon','cover','showcase','desktop','mobile','video','verticalVideo'] as const;
type Role=typeof roles[number];
export type Manifest={rating?:unknown;languages?:unknown;categories?:unknown;tags?:unknown;keywords?:unknown;
  platforms?:unknown;orientation?:unknown;texts?:unknown;assets?:unknown};
type Video={duration:number;codec:string;black?:boolean;frozen?:boolean;sampleError?:string};
export type Media={role:Role;slot:string;file:string;missing?:boolean;error?:string;unavailable?:string;
  preview?:number;bytes?:number;hash?:string;width?:number;height?:number;format?:string;rgb?:boolean;video?:Video;
  visual?:{bits:string;edges:number;bars:boolean;distance?:number;ref?:string};ocr?:string;ocrError?:string};
export type Publication={error?:string;reason?:string;manifest?:Manifest;media:Media[];durationMs:number};
export function object(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v)}
export const isVideo=(role:Role)=>role==='video'||role==='verticalVideo';
export function distance(a:string,b:string){let count=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])count++;return count}
const run=promisify(execFile);
export function mediaTool(name:string){
  const binary=fileURLToPath(new URL('../.cache/media/'+name+'.exe',import.meta.url));
  return existsSync(binary)?binary:name;
}
async function visual(image:Buffer){
  const img=sharp(image,{limitInputPixels:16_000_000,failOn:'error'}).removeAlpha().greyscale();
  const pixels=await img.clone().resize(9,8,{fit:'fill'}).raw().toBuffer();
  let bits='';
  for(let i=0;i<72;i++)if(i%9!==8)bits+=Number(pixels[i]>pixels[i+1]);
  const data=await img.resize(128,128,{fit:'fill'}).raw().toBuffer();
  let edges=0;
  for(let i=1;i<data.length;i++)if(i%128)edges+=Math.abs(data[i]-data[i-1]);
  const bars=[false,true].some(vertical=>[0,124].every(offset=>{
    let dark=0;
    for(let j=0;j<4;j++)for(let i=0;i<128;i++)if(data[vertical?128*i+offset+j:128*(offset+j)+i]<12)dark++;
    return dark>=500;
  }));
  return {bits,edges:Math.round(edges/16384*100)/100,bars};
}
async function video(path:string,m:Media){
  const input=['-protocol_whitelist','file','-f','mov','-enable_drefs','0','-i',path];
  const options={timeout:4000,maxBuffer:2_000_000,windowsHide:true,encoding:'buffer' as const};
  const file=await open(path,'r');
  const header=Buffer.alloc(32);
  try{await file.read(header,0,32,0)}finally{await file.close()}
  const bytes=header.toString('latin1');
  if(!bytes.includes('ftyp')){m.error='Не найден заголовок контейнера MP4';return}
  if(!/^....ftyp(isom|iso[2-9]|mp4[12]|avc1|M4V |dash)/s.test(bytes)){
    m.unavailable='Тип контейнера не поддержан локальным анализатором';return;
  }
  try{
    const {stdout}=await run(mediaTool('ffprobe'),['-v','error','-max_alloc','67108864','-select_streams','v:0',
      '-show_entries','stream=width,height,codec_name:format=duration','-of','json',...input],options);
    const info=JSON.parse(stdout.toString()),stream=info.streams?.[0],duration=Number(info.format?.duration);
    if(!stream||!Number.isFinite(duration)||duration<=0){m.error='Нет видеодорожки или длительности';return}
    Object.assign(m,{format:'mp4',width:stream.width,height:stream.height});
    m.video={duration,codec:stream.codec_name};
  }catch(e){
    const err=e as {code?:number};
    if(err.code===1)m.error='Не удаётся прочитать видеодорожку MP4';
    else m.unavailable='FFprobe недоступен или истекло время чтения';
    return;
  }
  if(m.width!*m.height!>9_000_000||m.video.duration>29){
    m.video.sampleError='Превышен лимит разбора кадров';return;
  }
  try{
    const {stdout}=await run(mediaTool('ffmpeg'),['-nostdin','-v','error','-max_alloc','67108864','-threads','1',...input,
      '-an','-t','28','-vf','fps=1,scale=320:180,format=gray','-frames:v','28','-f','rawvideo','pipe:1'],options);
    const size=320*180,n=Math.floor(stdout.length/size);
    if(!n){m.video.sampleError='Нет кадров в выборке';return}
    let dark=0,still=0;
    for(let i=0;i<n;i++){
      let light=0,delta=0;
      for(let j=i*size;j<(i+1)*size;j++){
        light+=stdout[j];if(i)delta+=Math.abs(stdout[j]-stdout[j-size]);
      }
      dark=light/size<12?dark+1:0;still=i&&delta/size<0.7?still+1:0;
      if(dark>=2)m.video.black=true;
      if(still>=2)m.video.frozen=true;
    }
    return sharp(stdout.subarray(0,size),{raw:{width:320,height:180,channels:1}}).png().toBuffer();
  }catch{m.video.sampleError='FFmpeg не смог получить кадры за 4 с'}
}
export async function publication(root:string,a:Archive,shot:string):Promise<Publication>{
  const p:Publication={durationMs:0,media:[]},start=Date.now();
  if(!a.fullyRead)return {...p,...(a.executionState==='completed'?{error:a.reason}:{reason:a.reason})};
  if(!a.paths.includes('metadata.json'))return {...p,error:'В корне комплекта нет metadata.json'};
  const path=join(root,'metadata.json');
  if((await stat(path)).size>65536)return {...p,reason:'Лимит локального анализатора · 64 КиБ для metadata.json'};
  try{
    const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readFile(path)));
    if(!object(raw))throw Error();
    // Bound the depth before this data reaches IPC, report storage and the UI.
    let level:unknown[]=[raw];
    for(let depth=0;level.length;depth++){
      if(depth>12)return {...p,reason:'Лимит вложенности metadata.json · 12 уровней'};
      level=level.flatMap(v=>v&&typeof v==='object'?Object.values(v):[]);
    }
    p.manifest=raw;
  }catch{return {...p,error:'Ожидается объект JSON в UTF-8'}}
  const assets=p.manifest!.assets;
  if(object(assets)){
    for(const role of roles){
      const value=assets[role],list=role==='desktop'||role==='mobile';
      if(!value&&!['icon','cover','video'].includes(role))continue;
      const files=list&&Array.isArray(value)?value:[value];
      for(const [i,v] of files.slice(0,10).entries()){
        const file=typeof v==='string'?v:'';
        p.media.push({role,slot:list?role+'['+i+']':role,file,missing:!file||!a.paths.includes(file)});
      }
      if(files.length>10)p.reason='Лимит 10 файлов на тип скриншотов';
    }
  }
  const refs=await Promise.all([false,true].map(async mobile=>{
    const base=mobile?shot+'.mobile.png':shot;
    const candidates:{bits:string;ref:string}[]=[];
    for(const i of [0,1,2]){
      try{
        const bits=(await visual(await readFile(i?base+'.step'+i+'.png':base))).bits;
        candidates.push({bits,ref:i?'frame-'+(mobile?'m':'d')+i:mobile?'mobile':'screenshot'});
      }catch{ /* This view or step may have been skipped. */ }
    }
    return candidates;
  }));
  const samples=new Map<Media,Buffer>();
  for(const m of p.media){
    if(m.missing)continue;
    if(Date.now()-start>17000){m.unavailable='Лимит времени на материалы';continue}
    const src=join(root,m.file); // Only exact members of the validated archive inventory.
    m.bytes=(await stat(src)).size;
    let image:Buffer|undefined;
    if(isVideo(m.role)){
      image=await video(src,m);
    }else{
      if(m.bytes>16_000_000){m.unavailable='Лимит локального декодера · 16 МБ';continue}
      const bytes=await readFile(src);
      m.hash=createHash('sha256').update(bytes).digest('hex');
      if(bytes.length<8||!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&bytes.readUInt16BE(0)!==0xffd8){
        m.error='По содержимому файл не PNG и не JPEG';continue;
      }
      try{
        const meta=await sharp(bytes,{limitInputPixels:false}).metadata();
        if(meta.width*meta.height>16_000_000){m.unavailable='Лимит 16 мегапикселей';continue}
        Object.assign(m,{width:meta.width,height:meta.height,format:meta.format,rgb:bytes[24]===8&&bytes[25]===2&&!meta.hasAlpha});
        image=bytes;
      }catch{m.error='Повреждённое изображение';continue}
    }
    if(!image)continue;
    try{
      const v:NonNullable<Media['visual']>=m.visual=await visual(image);
      const ref=refs[m.role==='mobile'||m.role==='verticalVideo'?1:0];
      if(['desktop','mobile','video','verticalVideo'].includes(m.role))for(const candidate of ref){
        const d=distance(v.bits,candidate.bits);
        if(v.distance===undefined||d<v.distance){v.distance=d;v.ref=candidate.ref}
      }
      const preview=await sharp(image).resize({width:760,height:760,fit:'inside',withoutEnlargement:true}).png().toBuffer();
      const index=p.media.indexOf(m);
      try{
        await writeFile(shot+'.promo-'+index+'.jpg',await sharp(preview).resize({width:420,height:300,fit:'inside'}).jpeg({quality:80}).toBuffer());
        m.preview=index;
      }catch{ /* Optional preview is independent of file validation. */ }
      if(samples.size<8)samples.set(m,preview);
      else m.ocrError='Лимит 8 образцов OCR';
    }catch{m.error='Ошибка декодирования пикселей'}
  }
  if(samples.size){
    const {ocrWorker}=await import('./vision.ts');
    const worker=await ocrWorker(join(root,'..','ocr')).catch(()=>undefined);
    try{
      for(const [m,image] of samples){
        if(!worker||Date.now()-start>21000){m.ocrError='OCR недоступен или истёк бюджет времени';continue}
        try{m.ocr=(await worker.recognize(image)).data.text.trim().replace(/\s+/g,' ').slice(0,500)}
        catch{m.ocrError='Ошибка OCR'}
      }
    }finally{await worker?.terminate()}
  }
  p.durationMs=Date.now()-start;
  return p;
}
