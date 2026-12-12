import type {Page} from 'playwright-core';
import type {Box,Layout,View} from './model.ts';
import {brief} from './model.ts';
import {engine} from './registry.ts';
import {takeSample,type Sample,type Surface} from './graphics-probe.ts';

// On mobile a page without a viewport meta tag may use a much wider CSS viewport.
function pixels(b:Box,sample:Sample,width:number,height:number):Box{
  const sx=width/(sample.cssWidth||width),sy=height/(sample.cssHeight||height);
  return {x:b.x*sx,y:b.y*sy,width:b.width*sx,height:b.height*sy};
}

async function inspectFrame(sample:Sample,png:Buffer){
  const {default:sharp}=await import('sharp');
  const {width,height}=await sharp(png).metadata();
  for(const s of sample.surfaces){
    const b=pixels(s.visible,sample,width,height);
    const left=Math.max(0,Math.ceil(b.x)),top=Math.max(0,Math.ceil(b.y));
    const w=Math.floor(Math.min(width,b.x+b.width))-left,h=Math.floor(Math.min(height,b.y+b.height))-top;
    if(s.hidden||s.unsupported||w<32||h<32||s.intercepted>=20)continue;
    const {channels}=await sharp(png).extract({left,top,width:w,height:h}).removeAlpha().png()
      .toBuffer().then(buf=>sharp(buf).stats());
    s.deviation=Number(Math.max(...channels.map(c=>c.stdev)).toFixed(2));
  }
}

export async function capture(page:Page,layout:Layout,path:string){
  const photo=()=>page.screenshot({path,type:'png',timeout:1800});
  let saved=false;
  try{
    const first=await page.evaluate(takeSample);
    if(!first.surfaces.length){
      if(first.partial)layout.graphics={runs:[],surfaces:[],reason:'Наблюдатель недоступен'};
      return;
    }
    const firstFrame=await page.screenshot({type:'png',timeout:1800}).catch(()=>null);
    await page.waitForTimeout(240);
    const last=await page.evaluate(takeSample);
    const lastFrame=await photo();
    saved=layout.screenshot=true;
    const incomplete=first.partial||last.partial||first.surfaces.length!==last.surfaces.length;
    if(firstFrame)await inspectFrame(first,firstFrame).catch(()=>{});
    await inspectFrame(last,lastFrame).catch(()=>{});
    const {issues,runs}=evaluateGraphics(layout.view,first.surfaces,last.surfaces);
    for(const issue of issues)if(issue.box)issue.box=pixels(issue.box,last,layout.width,layout.height);
    const reason=incomplete?'Набор полотен изменился или превышен лимит 8':
      last.surfaces.some(s=>s.kind==='unknown'&&!s.attempts.length)?'Не наблюдалось создание контекста в основном окне':undefined;
    layout.graphics={runs,surfaces:last.surfaces,reason,firstDeviation:first.surfaces.map(s=>s.deviation??null)};
    layout.issues.push(...issues);
  }catch(e){layout.graphics={runs:[],surfaces:[],reason:brief(e)}}
  finally{
    if(!saved){
      try{await photo();layout.screenshot=true}catch{layout.screenshot=false}
    }
  }
}

export function evaluateGraphics(view:View,first:Surface[],last:Surface[]){
  const session=engine.begin('graphics');
  for(const current of last){
    const before=first.find(p=>p.key===current.key&&p.kind===current.kind);
    session.feed({view,before,current});
  }
  return session.finish();
}
