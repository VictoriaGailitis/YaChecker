import sharp from 'sharp';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {mediaTool} from '../src/publication.ts';

const dir=resolve('.test-data/film');
const output=resolve('docs/defense.mp4');
const capture=JSON.parse(await readFile(join(dir,'capture.json')));
const narration=JSON.parse(await readFile('scripts/film-voice.json'));
await mkdir('docs/film',{recursive:true});
for(const [i,key] of [[7,'before'],[8,'fix'],[12,'after']]){
  const name='ide-'+key+'.png';
  const tmp=join(dir,name),stored=resolve('docs/film',name);
  try{await copyFile(tmp,stored)}catch{await copyFile(stored,tmp)}
  capture[i]=[[name,1]];
}
const fmt=n=>String(n).padStart(2,'0');
const stamp=ms=>fmt(Math.floor(ms/3600000))+':'+fmt(Math.floor(ms/60000)%60)+':'+fmt(Math.floor(ms/1000)%60)+','+String(Math.floor(ms%1000)).padStart(3,'0');
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const audio=[],ff=[],subs=[],times=[];
let ticks=0,seq=0,idx=0;
sharp.concurrency(1);
for(let i=1;i<=narration.length;i++){
  const frames=capture[i],weight=frames.reduce((a,f)=>a+f[1],0);
  const wav=await readFile(join(dir,'voice-'+i+'.wav'));
  if(wav.readUInt32LE(24)!==22050||wav.readUInt16LE(22)!==1||wav.readUInt16LE(34)!==16)throw Error('Expected 22050 Hz mono PCM16');
  const di=wav.indexOf(Buffer.from('data'));
  if(di<0)throw Error('No PCM');
  const pcm=wav.subarray(di+8,di+8+wav.readUInt32LE(di+4));
  const lead=6*1764,span=Math.ceil((lead+pcm.length)/1764)+(i===23?24:1);
  audio.push(Buffer.alloc(lead),pcm,Buffer.alloc(span*1764-lead-pcm.length));
  const [label,voice]=narration[i-1];
  const title=i<4?'ЗАПУСК':i<=6?'ОТЧЁТ':i<=12?'ИСПРАВЛЕНИЕ':i<=16?'СБОЙ И ВОССТАНОВЛЕНИЕ':i<=18?'РЕГРЕССИЯ':i===23?'РЕЗУЛЬТАТЫ':'АРХИТЕКТУРА И ПРОВЕРКИ';
  const phrases=voice.match(/[^.!?]+[.!?]+/gu)||[voice];
  let offset=0;
  for(const part of phrases){
    const at=n=>stamp(ticks*40+240+Math.round(n*pcm.length/44.1/voice.length));
    subs.push(++seq+'\n'+at(offset)+' --> '+at(offset+part.length)+'\n'+part.trim()+'\n');
    offset+=part.length;
  }
  times.push([Math.round(ticks*.04*100)/100,label]);
  const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="864">
    <rect width="1536" height="864" fill="#1e1a34"/>
    <g font-family="Segoe UI,Arial,sans-serif" font-weight="700">
    <text x="96" y="37" font-size="24" fill="#ceff86">GameCheck</text>
    <text x="284" y="36" font-size="18" letter-spacing="1.4" fill="#d7cfff">${title}</text>
    <text x="1440" y="36" font-size="19" text-anchor="end" fill="#d9d5ed">${fmt(i)}   /   23</text>
    <text x="96" y="825" font-size="31" fill="#faf9ff">${escape(label)}</text></g>
    <rect x="96" y="848" width="1344" height="4" rx="2" fill="#443f60"/>
    <rect x="96" y="848" width="${Math.round(i*1344/23)}" height="4" rx="2" fill="#ceff86"/></svg>`);
  const base=await sharp(svg).png().toBuffer();
  let spent=0,w=0;
  for(const [j,[name,wt]] of frames.entries()){
    const src=join(dir,name);
    const image=name.startsWith('ide-')?await sharp(src).resize(1344,712,{fit:'contain',background:'#171717'}).png().toBuffer():await readFile(src);
    const out='composed-'+(++idx)+'.png';
    await sharp(base).composite([{input:image,left:96,top:56}]).png({compressionLevel:2}).toFile(join(dir,out));
    w+=wt;
    const next=Math.min(span-(frames.length-1-j),Math.max(spent+1,Math.round(span*w/weight)));
    ff.push("file '"+out+"'\nduration "+((next-spent)/25).toFixed(3));
    spent=next;
  }
  if(spent!==span)throw Error('Timeline error');
  ticks+=span;
}
ff.push("file 'composed-"+idx+".png'");
await writeFile(join(dir,'frames.txt'),ff.join('\n'));
await writeFile(join(dir,'speech.pcm'),Buffer.concat(audio));
await writeFile('docs/defense.srt',subs.join('\n'));
await writeFile(join(dir,'times.json'),JSON.stringify(times));
console.log('Frames',idx,'seconds',ticks/25);
if(ticks/25>300||ticks/25<180)throw Error('Duration out of bounds');
execFileSync(mediaTool('ffmpeg'),['-hide_banner','-nostdin','-loglevel','error','-y','-threads','2','-f','concat','-safe','1','-i','frames.txt',
  '-f','s16le','-ar','22050','-ac','1','-i','speech.pcm','-i',resolve('docs/defense.srt'),
  '-map','0:v','-map','1:a','-map','2:s','-vf','fps=25,format=yuv420p','-c:v','libx264','-threads','2','-preset','veryfast','-crf','17',
  '-c:a','aac','-b:a','96k','-ar','44100','-c:s','mov_text','-metadata:s:s:0','language=rus','-metadata:s:a:0','language=rus',
  '-metadata','title=GameCheck · От загрузки до исправления','-t',String(ticks/25),'-movflags','+faststart',output],
  {cwd:dir,windowsHide:true,stdio:'inherit'});
console.log(output);
