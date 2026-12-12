import type {Page} from 'playwright-core';
import {createHash} from 'node:crypto';
import {readScene} from './scene.ts';
import {center,inside,normalized,type Choice,type Vision} from './vision.ts';
import {allowedAt,readSceneAgain} from './explore.ts';

const names:Record<string,string[]>={
  settings:['настройки','settings','options','параметры','⚙','⚙️'],
  help:['помощь','help','как играть','how to play','?'],
  play:['играть','старт','начать','start','play'],
  sound:['звук','sound','аудио','audio','громкость','volume'],
  rules:['правила','rules','правила игры'],about:['об игре','about','credits','авторы'],
  pause:['пауза','pause','⏸','⏸️'],resume:['продолжить','resume'],
  back:['назад','back','в меню','главное меню','вернуться','←'],
  close:['закрыть','close','×','✕','✖'],
  controls:['управление','controls','клавиши','keyboard controls'],
  graphics:['графика','graphics','изображение','display settings'],
  language:['язык','language','языки','languages'],
  records:['таблица рекордов','рекорды','лучшие результаты','high scores','leaderboard'],
  guide:['обучение','tutorial','подсказки','tips'],
  accessibility:['доступность','accessibility']
};
const kinds=Object.keys(names);
export const purpose=(s:string)=>kinds.find(k=>names[k].includes(normalized(s)));
export const sortActions=(keys:string[])=>keys.sort((a,b)=>kinds.indexOf(a)-kinds.indexOf(b));
export const hash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,20);

function domSnapshot(){
  const visible=(e:Element)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  const dialogs=Array.from(document.querySelectorAll('dialog[open],[aria-modal=true],[role=dialog]')).filter(visible);
  const modal=dialogs.at(-1),scope=modal||document;
  const headings=Array.from(scope.querySelectorAll('h1,h2,h3,[role=heading]')).filter(visible)
    .map(e=>e.textContent?.trim().replace(/\s+/g,' ').slice(0,90)).filter(Boolean).slice(0,4);
  const els=Array.from(document.querySelectorAll('button,[role=button],input[type=button],details>summary'));
  const controls=els.slice(0,160).flatMap((e,index)=>{
    if(!visible(e)||modal&&!modal.contains(e)||e.closest('form,a,[inert],[aria-disabled=true]')||e.matches(':disabled'))return [];
    const rect=e.getBoundingClientRect();
    if(rect.width<3||rect.height<3)return [];
    const refs=e.getAttribute('aria-labelledby')?.trim().split(/\s+/).slice(0,6);
    const named=refs?.map(id=>document.getElementById(id)?.textContent?.trim()).join(' ');
    const values=[named,e.getAttribute('aria-label'),e instanceof HTMLInputElement?e.value:(e as HTMLElement).innerText,
      e.getAttribute('title'),e.querySelector('img')?.getAttribute('alt'),e.querySelector('svg title')?.textContent]
      .map(x=>x?.trim()).filter((x):x is string=>!!x);
    const {x,y,width,height}=rect;
    let clipped=false;
    for(let parent=e.parentElement;parent;parent=parent.parentElement){
      const r=parent.getBoundingClientRect(),style=getComputedStyle(parent);
      if(/scroll|auto/.test(style.overflowY)&&(y+height/2<r.top||y+height/2>r.bottom)||
          /scroll|auto/.test(style.overflowX)&&(x+width/2<r.left||x+width/2>r.right))clipped=true;
    }
    return [{index,values:values.map(v=>v.slice(0,100)),box:{x,y,width,height},
      hit:e.contains(document.elementFromPoint(x+width/2,y+height/2)),id:e.id.slice(0,80),
      scroll:clipped||y<0||y+height>innerHeight||x<0||x+width>innerWidth}];
  });
  const text=(modal as HTMLElement||document.body).innerText.slice(0,480);
  return {controls,headings,partial:els.length>160||dialogs.length>1,text,modal:!!modal,
    canvas:!modal&&Array.from(document.querySelectorAll('canvas')).some(visible),
    title:document.title.slice(0,100),url:location.pathname+location.hash.slice(0,120)};
}
export type Candidate=Choice&{key:string;index?:number;scroll?:boolean;conflict?:boolean;id?:string};
export type Screen={title:string;anchor:string;signature:string;modal:boolean;partial:boolean;items:Candidate[];unnamed:number;canvas:boolean;
  ignored?:number;stamp?:string};
export function selections(state:Screen,key:string){
  const matches=state.items.filter(c=>c.key===key);
  if(!matches.length)return {reason:'Кнопка отсутствует'};
  if(matches.length!==1)return {reason:'Найдено несколько подходящих кнопок'};
  if(matches[0].conflict)return {reason:'Подписи кнопки противоречат друг другу'};
  if(state.partial)return {reason:'Неполный список кнопок или несколько окон'};
  return {item:matches[0]};
}
export async function screen(page:Page,png:Buffer|undefined,vision:()=>Promise<Vision>,ocr:boolean):Promise<Screen>{
  const dom=await page.evaluate(domSnapshot);
  const items:Candidate[]=[];
  let unnamed=0,ignored=0;
  for(const c of dom.controls){
    if(!c.values.length){unnamed++;continue}
    const label=c.values.find(s=>purpose(s)&&/\p{L}/u.test(s))||c.values.find(s=>purpose(s));
    if(!label){ignored++;continue}
    const key=purpose(label)!;
    items.push({label,key,source:'DOM',id:c.id,index:c.index,box:c.box,scroll:c.scroll,hit:c.hit,
      conflict:c.values.some(s=>purpose(s)!==key)});
  }
  let partial=dom.partial;
  if(dom.canvas){
    const scene=await page.evaluate(readScene);
    const captions=scene?.buttons.filter(c=>c.source!=='DOM')||[];
    for(const c of captions){
      const key=purpose(c.label);
      if(key)items.push({...c,key});
    }
    if(ocr&&png&&!items.length){
      const scan=await (await vision()).scan(png);
      const v=page.viewportSize()!;
      for(const b of scan.contours){
        const label=scan.buttons.find(c=>inside(b,center(c.box)))||
          scan.words.filter(w=>w.confidence>=85&&purpose(w.text)&&inside(b,center(w.box))).map(w=>({label:w.text,confidence:w.confidence}))[0];
        if(!label){unnamed++;continue}
        const key=purpose(label.label);
        const sx=(scene?.cssWidth||v.width)/v.width,sy=(scene?.cssHeight||v.height)/v.height;
        const box={x:b.x*sx,y:b.y*sy,width:b.width*sx,height:b.height*sy};
        if(!key||captions.some(c=>inside(box,center(c.box))&&purpose(c.label)!==key))continue;
        items.push({label:label.label,key,source:'OCR',box,confidence:label.confidence});
      }
    }
    if(!scene||scene.limited&&!items.some(c=>c.source==='DOM'))partial=true;
  }
  const title=dom.headings.join(' · ')||dom.title||'Экран игры';
  const anchor=hash(JSON.stringify([dom.url,normalized(title),dom.modal]));
  const labels=items.map(c=>c.key).sort();
  const signature=hash(JSON.stringify([anchor,labels,normalized(dom.text).replace(/\d+|[♥❤]+/g,'#')]));
  return {title,anchor,signature,modal:dom.modal,partial,items,unnamed,ignored,canvas:dom.canvas};
}

// Only scroll a previously identified control. Re-read its identity and hit target after scrolling.
export async function checkTarget(page:Page,original:Screen,item:Candidate,vision:()=>Promise<Vision>){
  if(item.scroll&&item.index!=null){
    await page.evaluate(index=>document.querySelectorAll('button,[role=button],input[type=button],details>summary')[index]
      ?.scrollIntoView({block:'center',inline:'center',behavior:'instant'}),item.index);
    await page.waitForTimeout(140);
  }
  if(item.source==='OCR'){
    const p=center(item.box);
    if(!await allowedAt(page,item,p.x,p.y))return;
    return item;
  }
  const now=await screen(page,undefined,vision,false);
  const c=selections(now,item.key).item;
  if(!c||now.anchor!==original.anchor||c.source!==item.source||item.id!==c.id||c.hit===false)return;
  const p=center(c.box);
  if(c.source!=='DOM'&&(!await allowedAt(page,c,p.x,p.y)||!await readSceneAgain(page,c,p.x,p.y)))return;
  return c;
}
