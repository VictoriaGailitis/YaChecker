import {readFile,mkdir,writeFile} from 'node:fs/promises';
import JSZip from 'jszip';

const base=new URL('./',import.meta.url);
const out=new URL('builds/',base);
await mkdir(out,{recursive:true});
const files={};
for(const name of ['index.html','trail.js','style.css','trail.svg'])files[name]=await readFile(new URL('game/'+name,base),'utf8');
for(let i=1;i<=5;i++){
  const v={...files};
  v['index.html']+='\n<!-- trail '+i+' -->';
  if(i===2||i===5)v['index.html']=v['index.html'].replace('src="trail.svg"','src="badges/trail.svg"');
  if(i===3)v['trail.js']+='\n// The Promise has moved.\nsetTimeout(function drawTrail(){throw Error("Trail overlay failed")},80);\n';
  if(i===2||i===3)v['trail.js']+='\nsetTimeout(function trailSeed(){Promise.reject(Error("Trail seed unavailable"))},35);\n';
  const zip=new JSZip();
  for(const [file,body] of Object.entries(v))zip.file(file,body,{date:new Date('2026-01-01T00:00:00Z')});
  await writeFile(new URL('trail-'+i+'.zip',out),await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
}
