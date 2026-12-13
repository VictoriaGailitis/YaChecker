// Real Playwright WebM, with two timestamped VS Code screencasts inserted at the corresponding report.
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {mediaTool} from '../src/publication.ts';

const dir=resolve('.test-data/film'), out=resolve('docs/defense.mp4');
const read=async path=>JSON.parse(await readFile(join(dir,path),'utf8'));
const time=await read('web.json');
const probe=path=>JSON.parse(execFileSync(mediaTool('ffprobe'),['-v','error','-print_format','json','-show_streams','-show_format',path],{encoding:'utf8',cwd:dir}));
const web=probe('web.webm');
const end=Math.round(1000*Number(web.format.duration));
const offset=time.end-end;
if(Math.abs(offset)>2500)throw Error('Verify clock skew '+offset);
console.log({end,offset});
const clips=[],inputs=['-i','web.webm'];
for(const name of ['fix','show']){
  const {frames,duration}=await read('editor-live/'+name+'.json');
  if(frames.length<15)throw Error('Incomplete editor recording');
  const list=frames.map(([path,at],i)=>{
    const next=frames[i+1]?.[1]??duration;
    return "file '"+path+"'\nduration "+Math.max(.001,(next-(i?at:0))/1000);
  });
  list.push("file '"+frames.at(-1)[0]+"'");
  await writeFile(join(dir,'editor-live',name+'.txt'),list.join('\n')+'\n');
  inputs.push('-f','concat','-safe','1','-i','editor-live/'+name+'.txt');
  clips.push(duration);
}
const cuts=[],chapters={};
let from=0,cursor=0;
function add(source,start,stop){
  const ix=cuts.length;
  const segment='['+source+':v]trim=start='+start/1000+':end='+stop/1000+',setpts=PTS-STARTPTS,fps=25,scale=1440:810:flags=lanczos,setsar=1,format=yuv420p[v'+ix+']';
  cursor+=stop-start;cuts.push(segment);
}
const available=Math.max(0,end+clips[0]+clips[1]-190000);
for(const [key,ms] of Object.entries(time)){
  const at=Math.max(0,ms-offset);
  if(key==='upload2'||key==='upload3'){
    add(0,from,at);from=at;
    const i=key==='upload2'?0:1;
    chapters[i?'editor2':'editor1']=cursor;
    add(1+i,0,clips[i]);
  }
  if(key.startsWith('report')&&key!=='report3'){
    const drop=Math.min(available/4,Math.max(0,ms-time['upload'+key.at(-1)]-9600));
    if(drop>500){add(0,from,at-drop-600);from=at-600}
  }
  chapters[key]=Math.round(cursor+at-from);
}
add(0,from,end);
const graph=cuts.join(';')+';'+cuts.map((_,i)=>'[v'+i+']').join('')+'concat=n='+cuts.length+':v=1:a=0[final]';
await writeFile(join(dir,'times.json'),JSON.stringify(chapters,null,2));
console.log(chapters);
execFileSync(mediaTool('ffmpeg'),['-hide_banner','-loglevel','error','-y','-threads','2',...inputs,
 '-filter_complex_threads','2','-filter_complex',graph,'-map','[final]','-an','-c:v','libx264','-threads','4','-crf','16','-preset','veryfast',
 '-metadata','title=YaChecker | Проверка пяти версий HTML5-игры','-movflags','+faststart',out],{cwd:dir,stdio:'inherit'});
const info=probe(out);
console.log(info.format.duration,info.streams.map(s=>[s.codec_name,s.width,s.height,s.nb_frames]));
if(+info.format.duration<180||+info.format.duration>300||info.streams.length!==1)throw Error('Invalid recording');
