import type {Plan,Visit} from './paths.ts';
import {local} from '../scripts/prepare-deep.mjs';
import {menuInfo,behavior,rotate,activityError,installActivity} from './activity.ts';
import type {Activity} from './deep.ts';
import {observeScenes} from './scene.ts';
import {engine} from './registry.ts';
import type {Vision} from './vision.ts';
import './env.ts';
import {installGraphicsProbe} from './graphics-probe.ts';
import {capture} from './graphics.ts';
import { inspectLayout,screens } from './layout.ts';
import { chromium, type Browser } from 'playwright-core';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { limits, brief, observationWindow, type Job, type Runtime, type Observation } from './model.ts';
import {trackRequests,mergeMobile} from './request-sites.ts';
import {sdkReady} from './browser-rules.ts';

const mime:Record<string,string>={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',
  svg:'image/svg+xml',json:'application/json',wasm:'application/wasm',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',
  gif:'image/gif',webp:'image/webp',avif:'image/avif',mp3:'audio/mpeg',ogg:'audio/ogg',wav:'audio/wav',mp4:'video/mp4',
  webm:'video/webm',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',txt:'text/plain',xml:'application/xml'};

type Link = {location:string;target?:string};
async function references(root:string,origin:string) {
  const index=join(root,'index.html');
  const result=new Map<string,Link|null>();
  if((await stat(index)).size>2_000_000) return result;
  const pending:DefaultTreeAdapterMap['node'][]=[parse(await readFile(index,'utf8'),{sourceCodeLocationInfo:true})];
  const ids=new Map<string,number>();
  let base=origin+'/';
  const elements:DefaultTreeAdapterMap['element'][]=[];
  while(pending.length){
    const node=pending.pop()!;
    if('childNodes' in node) for(let i=node.childNodes.length-1;i>=0;i--) pending.push(node.childNodes[i]);
    if(!('attrs' in node))continue;
    const id=node.attrs.find(a=>a.name==='id')?.value;
    if(id)ids.set(id,(ids.get(id)||0)+1);
    if(node.tagName==='base') {
      try{base=new URL(node.attrs.find(a=>a.name==='href')?.value||'',origin).href}catch{}
    }else elements.push(node);
  }
  for(const node of elements){
    const id=node.attrs.find(a=>a.name==='id')?.value;
    const attr=node.attrs.find(a=>a.name==='src'||a.name==='poster'||(node.tagName==='link'&&a.name==='href'));
    const loc=attr&&node.sourceCodeLocation?.attrs?.[attr.name];
    if(!attr||!loc)continue;
    try{
      const url=new URL(attr.value,base);
      url.hash='';
      result.set(url.href,result.has(url.href)?null:{
        location:'index.html:'+loc.startLine+':'+loc.startCol,
        target:id && ids.get(id)===1 ? node.tagName+'#'+id.slice(0,120)+'['+attr.name+']':undefined
      });
    }catch{}
  }
  return result;
}

// Runs before game scripts. Do not install a fake global or invoke an SDK method here.
function instrument(){
  const emit=(value:object)=>console.debug('__gamecheck__', JSON.stringify(value));
  addEventListener('unhandledrejection',e=>{
    const r=e.reason;
    emit({type:'rejection',message:String(r?.message??r).slice(0,800),stack:String(r?.stack??'').slice(0,2200)});
  });
  const observed=new WeakSet<object>();
  const sdk=(phase:string)=>emit({type:'sdk',phase});
  function watch(){
    const ya=(window as any).YaGames;
    if(!ya || typeof ya.init!=='function'||observed.has(ya))return;
    const init=ya.init;
    try{
      ya.init=function(...args:unknown[]){
        sdk('init');
        const failed=(r:any):never=>{
          emit({type:'sdk',phase:'rejected',message:String(r?.message??r).slice(0,800),stack:String(r?.stack??'').slice(0,2200)});
          throw r;
        };
        let result;
        try{result=init.apply(this,args)}catch(e){return failed(e)}
        return Promise.resolve(result).then(api=>{
          sdk('resolved');
          window.__gcActivity?.sdk(api);
          const loader=api?.features?.LoadingAPI;
          if(loader && typeof loader.ready==='function'&&!observed.has(loader)){
            const ready=loader.ready;
            try{
              loader.ready=function(...params:unknown[]){
                const result=ready.apply(this,params);
                sdk('ready');
                return result;
              };
              observed.add(loader);
            }catch{sdk('unobservable')}
          }
          return api;
        },failed);
      };
      observed.add(ya);
      sdk('loaded');
    }catch{sdk('unobservable')}
  }
  document.addEventListener('load',event=>{if(event.target instanceof HTMLScriptElement)watch()},true);
  addEventListener('DOMContentLoaded',watch,true);
}

export function browserOptions(){
  return {headless:true,timeout:12000,chromiumSandbox:true,
    args:['--disable-background-networking','--disable-extensions','--disable-sync','--disable-quic',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']};
}

export async function observe(job:Job,root:string,paths:string[],shot:string,activity?:Activity,plan:Plan={prior:[],previous:[]}):Promise<Runtime>{
  const files=new Set(paths);
  let adapterError='';
  const adapter=job.profile==='yandex-dev'?await local('yandex-dev-adapter.js').catch(()=>{adapterError='Официальный dev-адаптер не подготовлен. Выполните pnpm deep:prepare.';return null}):job.profile==='fixture-adapter'?await readFile(new URL('../qa/adapter/sdk.js',import.meta.url)):null;
  let origin='';
  const server=createServer((req,res)=>{
    let path:string;
    try{path=decodeURIComponent(new URL(req.url!,origin).pathname.slice(1))||'index.html'}
    catch{res.writeHead(400).end();return}
    if(req.headers.host!==origin.slice(7)||!['GET','HEAD'].includes(req.method!)){res.writeHead(403).end();return}
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type',mime[extname(path).slice(1).toLowerCase()]||'application/octet-stream');
    if(adapterError&&path==='sdk.js'){res.writeHead(503).end();return}
    if(adapter && path==='sdk.js'){res.end(adapter);return}
    if(!files.has(path)){res.writeHead(404).end();return}
    createReadStream(join(root,path)).on('error',()=>res.destroy()).pipe(res);
  });
  const windowMs=observationWindow(job.observationMs);
  const rt:Runtime={executionState:'completed',events:[],windowMs};
  let browser:Browser|undefined;
  let vision:Promise<Vision>|undefined;
  const getVision=()=>vision??=import('./vision.ts').then(m=>m.createVision(join(root,'..','ocr')));
  rt.sdkMode=job.profile==='yandex-dev'?adapterError||'Yandex SDK Dev · локальный мок из sdk-dev-proxy --dev-mode=true':job.profile==='fixture-adapter'?'Тестовый адаптер YaChecker':'Из сборки';
  rt.exploreRequested=job.scope==='explore'||!!activity;
  try{
    await new Promise<void>((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    origin='http://127.0.0.1:'+(server.address() as import('node:net').AddressInfo).port;
    const refs=await references(root,origin);
    rt.sdkTag=refs.has(origin+'/sdk.js');
    browser=await chromium.launch(browserOptions());
    rt.browser=browser.version();
    const layouts:NonNullable<Runtime['layouts']>=rt.layouts=[];
    for(const view of ['desktop','mobile'] as const){
      const current:Runtime=view==='desktop'?rt:{events:[],executionState:'completed'};
      try{
        await visit(browser,current,view);
      }catch(e){
        current.executionState=(e as Error).name==='TimeoutError'?'timed_out':'interrupted';
        current.reason=brief(e);
        layouts.push({view,...screens[view],targets:[],issues:[],reason:current.reason});
      }
      if(view==='mobile'){
        rt.mobileSDKReady=sdkReady(current.events.filter(e=>e.type==='sdk').map(e=>e.phase));
        const complete=mergeMobile(rt.events,current.events);
        if(!complete||current.truncated)rt.truncated=true;
        if((!complete||current.executionState!=='completed')&&rt.executionState==='completed'){
          rt.executionState=complete?current.executionState:'interrupted';
          rt.reason='Телефон · '+(current.reason||'Достигнут лимит наблюдений');
        }
      }
    }
    if(job.scope==='paths'){
      const {walk}=await import('./paths.ts');
      const maps:import('./paths.ts').Paths[]=rt.maps=[];
      for(const view of ['desktop','mobile'] as const){
        const visitBranch:Visit=fn=>visit(browser!,{events:[],executionState:'completed'},view,fn);
        const remaining=Math.max(0,job.startedAt+limits.workerMs-Date.now()-6000);
        const budget=Math.min(25000,remaining/(view==='desktop'?2:1));
        const graph=await walk(view,shot,paths,plan,visitBranch,getVision,Date.now()+budget);
        maps.push(graph);
      }
    }
    if(rt.exploreRequested){
      const views=layouts.flatMap(l=>l.exploration?[{view:l.view,trace:l.exploration}]:[]);
      if(views.length){
        const result=engine.run('explore',{views});
        rt.exploreRuns=result.runs;
        for(const issue of result.issues)layouts.find(l=>l.view===issue.view)?.issues.push(issue);
        const sequence=views.map(v=>v.view+'='+v.trace.steps.map(s=>s.label).join('/')).join('|');
        rt.anchor+='|'+sequence;
        if(views.length!==2||views.some(v=>v.trace.limitation||!v.trace.steps.length))rt.reached=false;
      }
    }
    async function visit(instance:Browser,rt:Runtime,view:keyof typeof screens,branch?:Parameters<Visit>[0]){
      let started=performance.now();
      const clean=(s:string)=>s.replaceAll(origin,'').slice(0,2200);
      const record=(e:Omit<Observation,'atMs'>)=>{
        if(rt.events.length>=limits.maxEvents){rt.truncated=true;return}
        rt.events.push({...e,atMs:Math.round(performance.now()-started)});
      };
      const context=await instance.newContext({serviceWorkers:'block',acceptDownloads:false,viewport:screens[view],
        locale:activity||job.profile==='yandex-dev'?'ru-RU':undefined,isMobile:view==='mobile',hasTouch:view==='mobile',deviceScaleFactor:1});
      try{
        const page=await context.newPage();
        const annotate=branch?undefined:await trackRequests(page,origin).catch(()=>undefined);
        page.setDefaultTimeout(2500);
        context.on('page',popup=>{if(popup!==page)void popup.close().catch(()=>{})});
        const blocked=new WeakSet<object>();
        let requests=0;
        await context.route('**/*',route=>{
          const req=route.request(), url=new URL(req.url());
          if(++requests>limits.maxEvents)rt.truncated=true;
          if(url.origin===origin && !rt.truncated && ['GET','HEAD'].includes(req.method()))return route.continue();
          blocked.add(req);
          record({type:'blocked',url:clean(req.url()),reason:'Вне разрешённых запросов стенда'});
          return route.abort();
        });
        await context.routeWebSocket('**/*',ws=>{
          record({type:'blocked',url:clean(ws.url()),reason:'WebSocket запрещён на стенде'});
          return ws.close();
        });
        await context.addInitScript(instrument);
        await context.addInitScript(installGraphicsProbe);
        if(branch||job.scope==='explore'||activity)await context.addInitScript(observeScenes);
        if(activity)await context.addInitScript(installActivity);
        const source=(url:string,kind:string)=>({kind,...(['fetch','xhr'].includes(kind)?undefined:refs.get(url))});
        const failedResponses=new WeakSet<object>();
        context.on('response',r=>{
          if(r.status()>=400)failedResponses.add(r.request());
          record({type:'http',url:clean(r.url()),status:r.status(),...source(r.url(),r.request().resourceType())});
        });
        context.on('requestfailed',r=>{
          if(!blocked.has(r)&&!failedResponses.has(r))record({type:'transport',url:clean(r.url()),reason:r.failure()?.errorText,...source(r.url(),r.resourceType())});
        });
        page.on('pageerror',e=>record({type:'exception',message:clean(e.message),stack:clean(e.stack||'')}));
        page.on('console',m=>{
          if(m.type()==='debug'&&m.text().startsWith('__gamecheck__ ')){
            try{
              const e=JSON.parse(m.text().slice(14));
              if(e.type==='sdk' && ['loaded','init','resolved','ready','unobservable'].includes(e.phase))record({type:'sdk',phase:e.phase});
              if(e.type==='sdk' && e.phase==='rejected')record({type:'sdk',phase:e.phase,message:clean(e.message),stack:clean(e.stack)});
              if(e.type==='rejection')record({type:'rejection',message:clean(e.message),stack:clean(e.stack)});
            }catch{}
          }else if(['warning','error'].includes(m.type()))record({type:'console',message:clean(m.text())});
        });
        started=performance.now();
        await page.goto(origin+'/',{waitUntil:'load',timeout:7000});
        if(branch){
          await page.waitForTimeout(420);
          if(page.url().split('#')[0]!==origin+'/')throw Error('Стартовая страница изменилась');
          return await branch(page,rt);
        }
        const anchor=()=>page.evaluate(()=>{
          const el=Array.from(document.querySelectorAll('button,[role=button],canvas,main')).find(e=>e.clientWidth&&e.clientHeight&&e.matches('button,[role=button],canvas'))
            ||document.querySelector('main')||document.body;
          return el?.clientWidth && el.clientHeight && el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
            ? (el.tagName+'#'+el.id+'|'+document.title).slice(0,250):'';
        });
        const before=await anchor();
        if(job.scope==='start'){
          const start=page.getByRole('button',{name:/^(Играть|Начать|Play|Start)$/i});
          if(await start.count()!==1 || !await start.isVisible())throw Error('Нет однозначной видимой кнопки старта');
          await start.click({timeout:1800});
          record({type:'action',message:'Нажата кнопка старта'});
        }
        await page.waitForTimeout(windowMs);
        const after=await anchor();
        rt.anchor=job.scope==='start'?before+' → '+after:after;
        rt.reached=Boolean(after)&&page.url().split('#')[0]===origin+'/'&&
          (job.scope!=='start'||!await page.getByRole('button',{name:/^(Играть|Начать|Play|Start)$/i}).first().isVisible());
        const layout=await inspectLayout(page,view,rt.anchor).catch(e=>({
          view,...screens[view],issues:[],targets:[],reason:brief(e),screenshot:false
        }));
        if(!rt.reached||rt.truncated)layout.reason='Не подтверждён выбранный экран или достигнут лимит событий';
        layouts.push(layout);
        await capture(page,layout,view==='desktop'?shot:shot+'.mobile.png');
        rt.screenshot=layout.screenshot;
        if((job.scope==='explore'||activity)&&layout.screenshot&&!rt.truncated&&page.url().split('#')[0]===origin+'/'){
          if(activity){
            try{
              if(view==='desktop')await menuInfo(page,activity);
              else{
                try{await rotate(page,activity,shot)}
                finally{await page.setViewportSize(screens.mobile);await page.waitForTimeout(350)}
              }
            }catch(e){activityError(activity,e)}
          }
          const {explore}=await import('./explore.ts');
          await explore(page,layout,view==='desktop'?shot:shot+'.mobile.png',rt.events,getVision,label=>record({type:'action',message:'Нажатие · '+label}),activity?1:2);
          if(activity&&view==='desktop'&&page.url().split('#')[0]===origin+'/'){
            const step=rt.layouts?.[0]?.exploration?.steps[0];
            activity.started=step?.reaction==='changed'&&/^(играть|начать|старт|start|play)$/i.test(step.label);
            try{
              const begin=rt.events.length;
              await behavior(page,activity,!!adapter);
              // Do not complete the first page's SDK handshake with events from a reload.
              for(const e of rt.events.slice(begin))if(e.type==='sdk'){e.type='console';e.message='Повторный запуск SDK · '+e.phase}
            }catch(e){activityError(activity,e);rt.reached=false}
          }
        }
        annotate?.(rt.events);
        if(rt.truncated){rt.executionState='interrupted';rt.reason='Достигнут лимит наблюдений'}
      }finally{await context.close().catch(()=>{})}
    }
  }catch(e){
    rt.executionState=(e as Error).name==='TimeoutError'?'timed_out':'interrupted';
    rt.reason=brief(e);
  }finally{
    if(vision)await vision.then(v=>v.close()).catch(()=>{});
    await browser?.close().catch(()=>{});
    server.closeAllConnections();
    server.close();
  }
  return rt;
}
