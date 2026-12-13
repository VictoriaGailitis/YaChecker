import {createRequire} from 'node:module';
import {copyFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import Tesseract from 'tesseract.js';
import pixelmatch from 'pixelmatch';
import type {Box} from './model.ts';

const require=createRequire(import.meta.url);
export type Word={text:string;confidence:number;box:Box};
export type Choice={label:string;box:Box;source:'DOM'|'Phaser'|'PixiJS'|'OCR'|'Canvas 2D';hit?:boolean;confidence?:number;contrast?:number};
export type ScanFrame={words:Word[];contours:Box[];buttons:Choice[]};
export const center=(b:Box)=>({x:b.x+b.width/2,y:b.y+b.height/2});
export const inside=(b:Box,p:{x:number;y:number})=>p.x>=b.x&&p.y>=b.y&&p.x<b.x+b.width&&p.y<b.y+b.height;
export const normalized=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
const allowed=new Map([['играть','play'],['начать','play'],['старт','play'],['play','play'],['start','play'],
  ['пауза','pause'],['pause','pause'],['настройки','settings'],['settings','settings']]);
export function action(s:string){return allowed.get(normalized(s))}
async function raw(png:Buffer){return sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true})}
export async function difference(a:Buffer,b:Buffer){
  const first=await raw(a),last=await raw(b);
  const {width,height}=first.info;
  if(width!==last.info.width||height!==last.info.height)throw Error('Изменился размер кадра');
  const count=pixelmatch(first.data,last.data,null,width,height,{threshold:.12});
  return Math.round(count*10000/(width*height))/100;
}
export async function contrast(png:Buffer,b:Box){
  const {data,info}=await raw(png);
  const values:number[]=[];
  const linear=(v:number)=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4;
  // Avoid rounded corners and outlines spilling onto the surrounding background.
  for(let y=Math.max(0,Math.ceil(b.y+b.height*.12));y<Math.min(info.height,b.y+b.height*.88);y+=2)
    for(let x=Math.max(0,Math.ceil(b.x+b.width*.08));x<Math.min(info.width,b.x+b.width*.92);x+=2){
      const i=(y*info.width+x)*4;
      values.push(.2126*linear(data[i])+.7152*linear(data[i+1])+.0722*linear(data[i+2]));
    }
  if(values.length<40)return;
  values.sort((a,b)=>a-b);
  return Number(((values[Math.floor(values.length*.97)]+.05)/(values[Math.floor(values.length*.03)]+.05)).toFixed(2));
}

async function contours(png:Buffer):Promise<Box[]>{
  const cv=await require('@techstark/opencv-js') as typeof import('@techstark/opencv-js');
  const {data,info:{width,height}}=await sharp(png).greyscale().raw().toBuffer({resolveWithObject:true});
  const m=cv.matFromArray(height,width,cv.CV_8UC1,new Uint8Array(data)),edges=new cv.Mat(),list=new cv.MatVector(),tree=new cv.Mat();
  const boxes:Box[]=[];
  try{
    cv.Canny(m,edges,35,100);
    cv.findContours(edges,list,tree,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);
    for(let i=0;i<Math.min(list.size(),6000);i++){
      const c=list.get(i);
      try{
        const b=cv.boundingRect(c),ratio=b.width/b.height;
        if(b.width<58||b.height<23||ratio<1.35||ratio>9||b.height>height*.34||b.width>width*.94)continue;
        if(cv.contourArea(c)<.69*b.width*b.height)continue;
        boxes.push({x:b.x,y:b.y,width:b.width,height:b.height});
      }finally{c.delete()}
    }
  }finally{m.delete();edges.delete();list.delete();tree.delete()}
  const unique:Box[]=[];
  for(const b of boxes.sort((a,b)=>b.width*b.height-a.width*a.height)){
    if(!unique.some(c=>inside(c,center(b))&&b.width>.7*c.width))unique.push(b);
    if(unique.length>=8)break;
  }
  return unique;
}

export async function ocrWorker(dir:string){
  await mkdir(dir,{recursive:true});
  for(const code of ['rus','eng']){
    const name=code+'.traineddata.gz';
    const pack=require('@tesseract.js-data/'+code);
    await copyFile(join(pack.langPath,'..','4.0.0_best_int',name),join(dir,name));
  }
  // A local langPath and disabled cache keep the OCR worker independent from network and user data.
  const worker=await Tesseract.createWorker('rus+eng',Tesseract.OEM.LSTM_ONLY,{langPath:dir,cacheMethod:'none',errorHandler:()=>{}});
  return worker;
}
export async function createVision(dir:string){
  const worker=await ocrWorker(dir);
  async function scan(png:Buffer):Promise<ScanFrame>{
    const boxes=await contours(png);
    const {width}=await sharp(png).metadata();
    const factor=width<600?2:1.5;
    const input=await sharp(png).resize(Math.round(width*factor)).png().toBuffer();
    await worker.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SPARSE_TEXT});
    const {data}=await worker.recognize(input,{},{blocks:true});
    const words:Word[]=[],buttons:Choice[]=[];
    for(const block of data.blocks||[])for(const p of block.paragraphs)for(const line of p.lines){
      const t=line.text.trim(),b=line.bbox;
      if(!t||line.confidence<50||words.length>=45)continue;
      const box={x:b.x0/factor,y:b.y0/factor,width:(b.x1-b.x0)/factor,height:(b.y1-b.y0)/factor};
      words.push({text:t.slice(0,100),confidence:Math.round(line.confidence),box});
    }
    await worker.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SINGLE_LINE});
    for(const b of boxes.slice(0,5)){
      const exact=words.find(w=>action(w.text)&&inside(b,center(w.box))&&w.confidence>=80);
      if(exact){buttons.push({box:b,label:exact.text,source:'OCR',confidence:exact.confidence});continue}
      const dx=Math.round(b.width*.07),dy=Math.round(b.height*.1);
      const crop=sharp(png).extract({left:b.x+dx,top:b.y+dy,width:b.width-2*dx,height:b.height-2*dy})
        .resize(Math.min(640,b.width*2)).greyscale();
      for(const light of [true,false]){
        const prep=light?crop.clone().threshold(218).negate():crop.clone().threshold(115);
        const img=await prep.png().toBuffer();
        const r=await worker.recognize(img,{},{blocks:true});
        const tokens=(r.data.blocks||[]).flatMap(block=>block.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words)))
          .filter(w=>/[\p{L}\p{N}]/u.test(w.text));
        if(tokens.length!==1)continue;
        const w=tokens[0],label=w.text.trim(),confidence=Math.round(w.confidence);
        if(!action(label)||confidence<75)continue;
        words.push({text:label,box:b,confidence});
        buttons.push({box:b,label,source:'OCR',confidence});break;
      }
    }
    return {words,contours:boxes,buttons};
  }
  return {scan,close:()=>worker.terminate()};
}
export type Vision=Awaited<ReturnType<typeof createVision>>;
