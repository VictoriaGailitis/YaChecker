import {readFile,writeFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import type {Page} from 'playwright-core';
import {brief,type View,type Issue,type Runtime,type Observation} from './model.ts';
import {engine} from './registry.ts';
import {browserFacts,success} from './browser-rules.ts';
import {difference,center,type Vision} from './vision.ts';
import {screen,sortActions,checkTarget,selections,hash,type Screen} from './path-screen.ts';
import {regionDifference} from './explore.ts';
import {canvasMismatch,canvasStamp,sameCanvas,summarizePaths,type Coverage,type ActionInfo} from './path-coverage.ts';

export type Route={view:View;keys:string[];labels:string[];anchors:string[];destination:string;frame:number;
  stamps?:(string|null)[]};
type Old={route:Route;runId:string};
export type Plan={prior:Old[];previous:Old[]};
export type PathNode={id:number;title:string;signature:string;modal:boolean;controls:string[];unnamed:number;
  actions?:ActionInfo[];partial?:boolean;ignored?:number};
export type Edge=Route&{from:number;to:number;source:string;scrolled:boolean;x:number;y:number;events:Observation[];
  faults:string[];change:number;noise:number;confirmed:boolean;visualOnly?:boolean;incomplete?:string;compare?:{runId:string;frame:number;delta:number}};
export type Replay={route:Route;runId:string;state:'reached'|'blocked'|'changed'|'untried';reason?:string;step?:number};
export type Paths={view:View;nodes:PathNode[];edges:Edge[];replays:Replay[];issues:Issue[];
  stops:{path:string;reason:string;from?:number;key?:string}[];clicks:number;branches:number;limited?:string;coverage?:Coverage};
export type Visit=(fn:(page:Page,rt:Runtime)=>Promise<void>)=>Promise<void>;
export const routeKey=(r:Pick<Route,'view'|'keys'>)=>r.view+'/'+r.keys.join('/');
export const pathTitle=(r:Route)=>(r.view==='mobile'?'Телефон':'Компьютер')+' · '+r.labels.join(' → ');
export const frameFile=(shot:string,view:View,index:number)=>shot+'.route-'+view[0]+index+'.png';
const depth=5,edgeLimit=10,clickLimit=18;
const starts=(a:string[],prefix:string[])=>prefix.every((v,i)=>v===a[i]);
export function compareRoute(old:Route,edge:Edge){
  if(routeKey(old)!==routeKey(edge)||old.anchors.join('/')!==edge.anchors.join('/'))return 'Изменился промежуточный экран';
  if(old.destination!==edge.destination)return 'Изменился конечный экран';
  if(canvasMismatch(old.stamps,edge.stamps))return 'Изменился кадр Canvas на пути';
  if(edge.incomplete)return edge.incomplete;
  if(!edge.confirmed)return 'Реакция на последнее действие не подтверждена';
}
export function verifyRoute(i:Issue,rt:Runtime){
  const old=i.route!;
  const g=rt.maps?.find(m=>m.view===old.view);
  const e=g?.edges.find(x=>routeKey(x)===routeKey(old));
  const replay=g?.replays.find(x=>routeKey(x.route)===routeKey(old));
  if(!e||!replay||replay.state!=='reached')return {why:replay?.reason||g?.limited||rt.reason||'Старый путь не пройден'};
  const why=compareRoute(old,e);
  if(why||rt.truncated||rt.executionState!=='completed')return {why:why||'Наблюдение прервано'};
  const title=pathTitle(e);
  if(i.group==='resources'){
    const ok=e.events.find(x=>success(x)&&(x.target||x.url)===i.target);
    return ok?{proof:title+' · GET '+ok.url+' → HTTP '+ok.status}:{why:'На этом пути нет успешного запроса того же ресурса'};
  }
  if(e.faults.length)return {why:'На шаге возникла другая ошибка. Требуется повторная проверка'};
  if(e.from===e.to||e.visualOnly)return {why:'После нажатия изменились только пиксели. Переход на другой экран не подтверждён'};
  return {proof:title+' · повторно достигнут тот же экран, ошибка не повторилась за 850 мс наблюдения'};
}

export async function walk(view:View,shot:string,files:string[],plan:Plan,visit:Visit,vision:()=>Promise<Vision>,deadline:number){
  const old=plan.prior.filter(p=>p.route.view===view);
  const graph:Paths={view,nodes:[],edges:[],clicks:0,branches:0,issues:[],stops:[],
    replays:old.map(p=>({...p,state:'untried'}))};
  const pending=old.map(p=>p.route.keys);
  // Replaying a saved route already covers every prefix of that route.
  const seen=new Set(pending.flatMap(p=>p.map((_,i)=>p.slice(0,i+1).join('/')))),expanded=new Set<number>();
  const within=()=>{
    if(Date.now()>=deadline)graph.limited='Истекло время обхода';
    if(graph.clicks>=clickLimit||graph.edges.length>=edgeLimit)graph.limited='Достигнут лимит переходов';
    return !graph.limited;
  };
  const frame=(id:number)=>frameFile(shot,view,id);
  const priority=new Set(pending);
  const expand=(state:Screen,prefix:string[],id:number)=>{
    if(prefix.length>=depth)return;
    if(expanded.has(id))return;
    expanded.add(id);
    const keys=sortActions([...new Set(state.items.map(c=>c.key))]);
    for(const key of keys){
      // Do not consume remaining clicks by alternating between pause and resume.
      if(prefix.at(-1)==='resume'&&key==='pause'&&prefix.includes(key))continue;
      const path=[...prefix,key];
      if(!seen.has(path.join('/'))&&seen.size<50){seen.add(path.join('/'));pending.push(path)}
    }
    // Saved paths take priority. Equal depths retain the deterministic selector order.
    pending.sort((a,b)=>priority.has(a)||priority.has(b)?Number(priority.has(b))-Number(priority.has(a)):a.length-b.length);
  };
  const variants=new Map<string,{stamp?:string;node:PathNode}[]>();
  const node=async(s:Screen,png:Buffer)=>{
    const bucket=variants.get(s.signature)||[];
    const found=bucket.find(v=>v.stamp&&s.stamp?sameCanvas(v.stamp,s.stamp):v.stamp===s.stamp);
    if(found)return found.node;
    const signature=bucket.length?hash(s.signature+'#'+bucket.length):s.signature;
    const actions=Array.from(new Map(s.items.map(({key,label})=>[key,{key,label}])).values());
    const n={id:graph.nodes.length,title:s.title,signature,modal:s.modal,controls:s.items.map(c=>c.label),unnamed:s.unnamed,
      actions,partial:s.partial,ignored:s.ignored};
    await writeFile(frame(n.id),png);
    graph.nodes.push(n);
    bucket.push({stamp:s.stamp,node:n});
    variants.set(s.signature,bucket);
    return n;
  };
  const stop=(path:string[],step:number,reason:string,from:number)=>{
    const r=graph.replays.find(r=>r.route.keys.join('/')===path.join('/'));
    if(r)Object.assign(r,{state:'blocked',reason,step});
    if(graph.stops.length<20)graph.stops.push({path:(r?.route.labels||path).join(' → '),reason,from,key:path[step-1]});
  };
  let scans=0;
  const inspect=async(page:Page,png:Buffer)=>{
    let state=await screen(page,png,vision,false);
    if(state.canvas&&!state.items.length){
      if(scans++>=4){graph.limited='Достигнут лимит OCR';state.partial=true}
      else state=await screen(page,png,vision,true);
    }
    if(state.canvas)state.stamp=await canvasStamp(png);
    return state;
  };
  const priorFrame=async(e:Edge,png:Buffer)=>{
    const ref=plan.previous.find(p=>routeKey(p.route)===routeKey(e))||old.find(p=>routeKey(p.route)===routeKey(e));
    if(!ref||!/^[a-f0-9-]{36}$/.test(ref.runId)||!Number.isInteger(ref.route.frame))return;
    try{
      const image=await readFile(frameFile(join(dirname(shot),ref.runId+'.png'),view,ref.route.frame));
      e.compare={runId:ref.runId,frame:ref.route.frame,delta:await difference(image,png)};
    }catch{/* A missing previous image supplies no evidence. */}
  };
  try{
    while((!graph.branches||pending.length)&&within()){
      graph.branches++;
      const task=pending.shift();
      await visit(async(page,rt)=>{
        const baseURL=page.url().split('#')[0],photo=()=>page.screenshot({type:'png',timeout:1700});
        let png=await photo(),state=await inspect(page,png),current=await node(state,png);
        expand(state,[],current.id);
        let goal=task||pending.shift();
        const keys:string[]=[],labels:string[]=[],anchors:string[]=[];
        const stamps:(string|null)[]=[state.stamp||null];
        while(goal&&keys.length<depth&&within()){
          const i=keys.length,key=goal[i];
          const halt=(reason:string)=>stop(goal!,i+1,reason,current.id);
          if(rt.truncated||page.url().split('#')[0]!==baseURL)return halt('Страница изменилась или журнал переполнен');
          const prior=graph.replays.find(r=>r.route.keys.join('/')===goal!.join('/'));
          if(prior&&prior.route.anchors[i]!==state.anchor)return halt('Промежуточный экран изменился');
          const oldStamp=prior?.route.stamps?.[i];
          if(oldStamp&&(!state.stamp||!sameCanvas(oldStamp,state.stamp)))return halt('Изменился промежуточный кадр Canvas');
          const {item,reason}=selections(state,key);
          if(!item)return halt(reason!);
          const first=await checkTarget(page,state,item,vision);
          if(!first)return halt('Центр кнопки перекрыт или недоступен');
          const base=await photo();
          await page.waitForTimeout(150);
          const before=await photo();
          const choice=await checkTarget(page,state,first,vision);
          if(!choice||page.url().split('#')[0]!==baseURL)return halt('Элемент изменился перед нажатием');
          const {x,y}=center(choice.box);
          if(choice.source!=='DOM'&&await regionDifference(png,before,choice,{view,...page.viewportSize()!,issues:[],targets:[]})>16)
            return halt('Изображение кнопки изменилось');
          const offset=rt.events.length;
          graph.clicks++;
          if(view==='mobile')await page.touchscreen.tap(x,y);
          else await page.mouse.click(x,y);
          await page.waitForTimeout(850);
          if(page.url().split('#')[0]!==baseURL)return halt('Действие сменило страницу');
          const after=await photo();
          const observed=rt.events.slice(offset).filter(e=>['http','exception','rejection','transport','blocked'].includes(e.type));
          const events=observed.slice(0,60);
          const next=await inspect(page,after);
          const noise=await difference(base,before),change=await difference(before,after);
          const to=await node(next,after);
          keys.push(key);labels.push(choice.label);anchors.push(state.anchor);
          stamps.push(next.stamp||null);
          const route:Route={view,keys:[...keys],labels:[...labels],anchors:[...anchors],destination:next.signature,frame:to.id};
          if(stamps.some(Boolean))route.stamps=[...stamps];
          const faults=engine.run('browser',browserFacts(events,files)).issues.filter(i=>i.group==='js'||i.group==='resources');
          const incomplete=rt.truncated||observed.length>events.length?'Журнал действий неполный':
            events.some(e=>e.type==='blocked')?'Есть заблокированный запрос':next.partial?'Неполный замер экрана':undefined;
          const edge:Edge={...route,from:current.id,to:to.id,x,y,scrolled:!!item.scroll,source:choice.source,noise,change,events,
            confirmed:next.signature!==state.signature||change>Math.max(1.2,noise*2+.8),incomplete,faults:faults.map(f=>f.checkId)};
          if(state.signature===next.signature)edge.visualOnly=true;
          const known=graph.edges.find(e=>routeKey(e)===routeKey(edge));
          if(known){
            if(known.destination!==edge.destination||known.from!==edge.from||known.to!==edge.to||
              edge.incomplete||!edge.confirmed||known.faults.join()!==edge.faults.join())known.incomplete='Повторы перехода дали разные результаты';
          }else{
            graph.edges.push(edge);
            await priorFrame(edge,after);
          }
          for(const fault of faults){
            const fingerprint=JSON.stringify([routeKey(route),fault.fingerprint]);
            if(!graph.issues.some(f=>f.fingerprint===fingerprint))graph.issues.push({...fault,route,fingerprint,
              evidence:pathTitle(route)+'\n'+fault.evidence,verify:'Повторите путь «'+labels.join(' → ')+'». '+fault.verify});
          }
          const replay=graph.replays.find(r=>routeKey(r.route)===routeKey(route));
          if(replay){
            const why=compareRoute(replay.route,edge);
            replay.state=why?'changed':'reached';replay.reason=why;
          }
          if(edge.incomplete||!edge.confirmed||faults.length){
            if(keys.length<goal.length)halt('Переход прерван на шаге '+keys.length);
            return;
          }
          expand(next,keys,to.id);
          state=next;current=to;png=after;
          if(keys.length===goal.length){
            // Collapse a single chain in the current page. With a fork, visit
            // shallow siblings first. Never move fresh actions ahead of saved paths.
            const children=pending.filter(p=>starts(p,keys));
            const candidate=children[0];
            const take=candidate&&(candidate===pending[0]||
              (children.length===1&&!priority.has(pending[0])&&candidate.length<=3));
            goal=take?pending.splice(pending.indexOf(candidate),1)[0]:undefined;
          }
        }
      });
    }
  }catch(e){graph.limited=brief(e)}
  for(const r of graph.replays)if(r.state==='untried')r.reason=graph.limited||'Путь не исследован';
  graph.coverage=summarizePaths(graph,depth);
  return graph;
}
