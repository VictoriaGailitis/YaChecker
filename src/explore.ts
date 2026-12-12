import {readFile} from 'node:fs/promises';
import type {Page} from 'playwright-core';
import {brief,type Layout,type Observation} from './model.ts';
import {readScene} from './scene.ts';
import {action,center,inside,normalized,difference,contrast,type Choice,type ScanFrame,type Vision} from './vision.ts';

export type Step={
  label:string;source:Choice['source'];point:{x:number;y:number};noise:number;change:number;localNoise:number;localChange:number;
  reaction:'changed'|'uncertain'|'error';events:Observation[];frame:number;
};
export type Exploration={
  menu:ScanFrame;engines:string[];steps:Step[];reason?:string;limitation?:string;ocrError?:string;
};
const empty=():ScanFrame=>({words:[],buttons:[],contours:[]});

export function uniqueAction(choices:Choice[],prior:string[]){
  const allowed=prior.length?['pause']:['play','settings'];
  for(const name of allowed){
    const matches=choices.filter(c=>action(c.label)===name);
    if(matches.length)return matches.length===1?matches[0]:undefined;
  }
}
export function reaction(noise:number,change:number,errors:boolean,localNoise=0,localChange=0):Step['reaction']{
  if(errors)return 'error';
  return change>Math.max(1.2,noise*2+.8)||localChange>Math.max(5,localNoise*2+2)?'changed':'uncertain';
}

export async function allowedAt(page:Page,choice:Choice,x:number,y:number){
  return page.evaluate(({source,x,y,text})=>{
    const hit=document.elementFromPoint(x,y);
    if(!hit||hit.closest('a,form,[inert],[aria-disabled=true]'))return false;
    if(source!=='DOM')return hit instanceof HTMLCanvasElement;
    const el=hit.closest('button,[role=button],input[type=button]');
    if(!el||el.matches(':disabled'))return false;
    const label=el.getAttribute('aria-label');
    const visible=el instanceof HTMLInputElement?el.value:(el as HTMLElement).innerText;
    const names=[label,visible].filter((v):v is string=>!!v?.trim());
    return names.length>0&&names.every(name=>name.trim().toLowerCase().replace(/\s+/g,' ')===text);
  },{source:choice.source,x,y,text:normalized(choice.label)});
}

export async function explore(page:Page,layout:Layout,path:string,events:Observation[],vision:()=>Promise<Vision>,log:(label:string)=>void,maxSteps=2){
  const trace:Exploration={menu:empty(),engines:[],steps:[]};
  layout.exploration=trace;
  const photo=()=>page.screenshot({type:'png',timeout:1800});
  const root=page.url().split('#')[0];
  const started=Date.now();
  try{
    const scan=async(png:Buffer,first:boolean)=>{
      const scene=await page.evaluate(readScene);
      if(!scene)throw Error('Нет доступа к сцене');
      if(scene.limited)trace.limitation=scene.limited;
      if(first)trace.engines=scene.engines;
      const sx=layout.width/scene.cssWidth,sy=layout.height/scene.cssHeight;
      const buttons:Choice[]=[];
      const add=(c:Choice)=>{
        const b=c.box;
        if(![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.width<2||b.height<2)return;
        if(!action(c.label)&&c.source!=='DOM'&&c.hit===undefined)return;
        if(buttons.some(o=>normalized(o.label)===normalized(c.label)&&
            (inside(o.box,center(b))||inside(b,center(o.box)))))return;
        buttons.push(c);
      };
      for(const c of scene.buttons){
        if(first&&c.hit===undefined)continue;
        const {x,y,width,height}=c.box;
        add({...c,box:{x:x*sx,y:y*sy,width:width*sx,height:height*sy}});
      }
      let ocr=empty();
      if(first||!buttons.some(c=>action(c.label))){
        try{ocr=await (await vision()).scan(png)}
        catch(e){trace.ocrError=brief(e)}
      }
      if(first){
        for(const s of layout.graphics?.surfaces||[]){
          if(s.kind!=='2d'||s.hidden||s.unsupported)continue;
          for(const t of s.texts){
            const {x,y,width,height}=t.box,b={x:x*sx,y:y*sy,width:width*sx,height:height*sy};
            if(ocr.contours.some(c=>inside(c,center(b))))add({box:b,label:t.text,source:'Canvas 2D'});
          }
        }
      }
      for(const c of ocr.buttons)add(c);
      if(first){
        for(const c of buttons.slice(0,12))c.contrast=await contrast(png,c.box);
        trace.menu={...ocr,buttons};
      }
      return {buttons,sx,sy};
    };
    let current:Buffer=await readFile(path);
    for(let index=0;index<maxSteps;index++){
      if(Date.now()-started>14000){trace.limitation='Лимит времени исследования';break}
      const {buttons,sx,sy}=await scan(current,index===0);
      const choice=uniqueAction(buttons,trace.steps.map(s=>s.label));
      if(!choice){trace.reason=index?'Дальнейших однозначных действий нет':'Нет однозначной кнопки старта или настроек';break}
      const point=center(choice.box);
      const x=point.x/sx,y=point.y/sy;
      if(choice.hit===false||buttons.some(b=>b!==choice&&inside(b.box,point))||
          !inside({x:0,y:0,width:layout.width,height:layout.height},point)||
          !await allowedAt(page,choice,x,y)){
        trace.reason='Центр кнопки недоступен для нажатия';break;
      }
      if(layout.view==='desktop')await page.mouse.move(x,y);
      await page.waitForTimeout(180);
      const base=await photo();
      await page.waitForTimeout(260);
      const before=await photo();
      const noise=await difference(base,before);
      if(page.url().split('#')[0]!==root||!await allowedAt(page,choice,x,y)){
        trace.reason='Экран или элемент изменился до нажатия';break;
      }
      if(choice.source!=='DOM'){
        const stable=await readSceneAgain(page,choice,x,y);
        if(!stable||await regionDifference(current,before,choice,layout)>18){
          trace.reason='Область кнопки изменилась до нажатия';break;
        }
      }
      log(choice.label);
      const offset=events.length;
      if(layout.view==='mobile')await page.touchscreen.tap(x,y);
      else await page.mouse.click(x,y);
      await page.waitForTimeout(850);
      if(page.url().split('#')[0]!==root){trace.limitation='Страница игры сменилась';break}
      const frame=index+1;
      current=await page.screenshot({path:path+'.step'+frame+'.png',type:'png',timeout:1800});
      const change=await difference(before,current);
      const related=events.slice(offset).filter(e=>['exception','rejection','transport'].includes(e.type)||(e.status||0)>=400).slice(0,8);
      const localNoise=await regionDifference(base,before,choice,layout);
      const localChange=await regionDifference(before,current,choice,layout);
      const result=reaction(noise,change,!!related.length,localNoise,localChange);
      trace.steps.push({label:choice.label,source:choice.source,point,noise,change,localNoise,localChange,reaction:result,events:related,frame});
      if(result!=='changed'||action(choice.label)!=='play')break;
    }
  }catch(e){trace.limitation=brief(e)}
}

export async function readSceneAgain(page:Page,c:Choice,x:number,y:number){
  if(c.source!=='Phaser'&&c.source!=='PixiJS')return true;
  const scene=await page.evaluate(readScene);
  return scene?.buttons.some(o=>o.source===c.source&&o.hit!==false&&normalized(o.label)===normalized(c.label)&&inside(o.box,{x,y}));
}
export async function regionDifference(a:Buffer,b:Buffer,c:Choice,l:Layout){
  const {default:sharp}=await import('sharp');
  const left=Math.max(0,Math.floor(c.box.x)),top=Math.max(0,Math.floor(c.box.y));
  const width=Math.min(l.width-left,Math.floor(c.box.width)),height=Math.min(l.height-top,Math.floor(c.box.height));
  if(width<2||height<2)return 100;
  const crop=(img:Buffer)=>sharp(img).extract({left,top,width,height}).png().toBuffer();
  return difference(await crop(a),await crop(b));
}
