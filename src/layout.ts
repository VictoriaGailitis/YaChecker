import type { Page } from 'playwright-core';
import {screens, type Layout,type View} from './model.ts';
import type {Measurement} from './facts.ts';
import {engine} from './registry.ts';
export {screens};

// This function executes in the page. Only send observations back, never executable markup.
export function measure():Measurement{
  const root=document.scrollingElement||document.documentElement;
  const width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
  const measured:Measurement['controls']=[];
  const style=getComputedStyle(document.documentElement),body=getComputedStyle(document.body);
  const overflow=(axis:'overflowX'|'overflowY')=>!['hidden','clip'].includes(
    style.overflowX==='visible'&&style.overflowY==='visible'?body[axis]:style[axis]);
  const dx=overflow('overflowX')?root.scrollWidth-width:0,dy=overflow('overflowY')?root.scrollHeight-height:0;
  function label(el:Element){
    const parts:string[]=[];
    for(let cur:Element|null=el;cur&&parts.length<6;cur=cur.parentElement){
      if(cur.id){parts.unshift('#'+CSS.escape(cur.id));break}
      const siblings=cur.parentElement?.children;
      parts.unshift(cur.localName+(siblings?':nth-child('+(Array.prototype.indexOf.call(siblings,cur)+1)+')':''));
    }
    return parts.join(' > ').slice(0,200);
  }
  const controls=document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role="button"]');
  for(const el of Array.from(controls).slice(0,200)){
    if(el.matches(':disabled')||el.closest('[hidden],[inert],[aria-disabled="true"]')||
      !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||getComputedStyle(el).pointerEvents==='none')continue;
    const r=el.getBoundingClientRect();
    if(r.width<2||r.height<2)continue;
    const target=label(el);
    const box={x:r.x,y:r.y,width:r.width,height:r.height};
    let left=0,top=0,right=width,bottom=height;
    for(let parent=el.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
      const css=getComputedStyle(parent),p=parent.getBoundingClientRect();
      if(css.overflowX!=='visible'){left=Math.max(left,p.left);right=Math.min(right,p.right)}
      if(css.overflowY!=='visible'){top=Math.max(top,p.top);bottom=Math.min(bottom,p.bottom)}
      if(css.position==='fixed')break;
    }
    const receivers=[[.5,.5],[.25,.25],[.25,.75],[.75,.25],[.75,.75]].map(([fx,fy])=>{
      const hit=document.elementFromPoint(r.x+r.width*fx,r.y+r.height*fy);
      return !hit||el.contains(hit)||hit.contains(el)?null:label(hit);
    });
    measured.push({target,box,bounds:[left,top,right,bottom],receivers});
  }
  return {width,height,dx,dy,controls:measured,partial:controls.length>200};
}

export async function inspectLayout(page:Page,view:View,anchor?:string):Promise<Layout>{
  const first=await page.evaluate(measure);
  await page.waitForTimeout(160);
  const last=await page.evaluate(measure);
  const targets=last.controls.map(c=>c.target);
  const result:Layout={view,...screens[view],anchor,targets,...engine.run('dom',{view,...screens[view],first,last})};
  if(last.partial||first.partial)result.reason='Проверены первые 200 элементов';
  if(JSON.stringify(first.controls.map(c=>c.target))!==JSON.stringify(targets))
    result.reason='Состав элементов менялся во время замера';
  return result;
}
