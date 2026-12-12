import type {Page} from 'playwright-core';
import {brief} from './model.ts';
import type {Activity,Signal,Saved} from './deep.ts';
import {measure} from './layout.ts';

type Key={db:string;store:string;id:string|number};
type Entry={kind:Saved['kind'];key:string;value:string|null};
declare global {interface Window {__gcActivity?:ReturnType<typeof installActivity>}}

// Injected only in the explicitly selected behavior scenario.
export function installActivity(){
  const contexts=new Set<AudioContext>(),media=new Set<HTMLMediaElement>();
  const ads:string[]=[],keys:Key[]=[];
  let ticks=0,state='',language='',player:any;
  const remember=(s:string)=>{if(ads.length<30)ads.push(s)};
  const raf=window.requestAnimationFrame;
  window.requestAnimationFrame=function(fn){
    return raf.call(window,t=>{ticks++;fn(t)});
  };
  if(window.AudioContext){
    window.AudioContext=new Proxy(window.AudioContext,{construct(target,args,newTarget){
      const ctx=Reflect.construct(target,args,newTarget);
      if(contexts.size<24)contexts.add(ctx);
      return ctx;
    }});
  }
  const play=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(){
    if(media.size<50)media.add(this);
    return play.call(this);
  };
  for(const name of ['put','add'] as const){
    const original=IDBObjectStore.prototype[name];
    IDBObjectStore.prototype[name]=function(this:IDBObjectStore,...args:any[]){
      const request:IDBRequest=Reflect.apply(original,this,args);
      request.addEventListener('success',()=>{
        const id=request.result,db=this.transaction.db.name,store=this.name;
        if(keys.length<20&&(typeof id==='number'||typeof id==='string'&&id.length<80)&&
          !keys.some(k=>k.db===db&&k.store===store&&k.id===id))keys.push({db,store,id});
      });
      return request;
    };
  }
  function sdk(api:any){
    try{
      language=String(api.environment?.i18n?.lang||'').slice(0,10);
      const game=api.features?.GameplayAPI;
      for(const key of ['start','stop'])if(typeof game?.[key]==='function'){
        const fn=game[key];
        game[key]=function(...args:any[]){const r=fn.apply(this,args);state=key;remember('game.'+key);return r};
      }
      if(typeof api.getPlayer==='function'){
        const fn=api.getPlayer;
        api.getPlayer=function(...args:any[]){
          const result=fn.apply(this,args);
          Promise.resolve(result).then(p=>{player=p},()=>{});
          return result;
        };
      }
      for(const method of ['showFullscreenAdv','showRewardedVideo']){
        const obj=api.adv,fn=obj?.[method];
        if(typeof fn!=='function')continue;
        obj[method]=function(info:any,...args:any[]){
          remember(method);
          if(!info?.callbacks)return fn.call(this,info,...args);
          const callbacks={...info.callbacks};
          for(const name of ['onOpen','onClose','onRewarded','onError'])if(typeof callbacks[name]==='function'){
            const cb=callbacks[name];
            callbacks[name]=function(...values:any[]){remember(name);return cb.apply(this,values)};
          }
          return fn.call(this,{...info,callbacks},...args);
        };
      }
    }catch{/* Read-only SDK objects remain untouched. */}
  }
  function signal():Signal{
    const all=new Set([...media,...document.querySelectorAll<HTMLMediaElement>('video,audio')]);
    return {audio:[...all].filter(m=>!m.paused&&!m.ended&&!m.muted&&m.volume>0).length,
      contexts:[...contexts].filter(c=>c.state==='running').length,ticks,state,
      paused:Array.from(document.querySelectorAll('button,[role=button]')).some(b=>b.checkVisibility()&&/^(продолжить|resume)$/i.test(b.textContent?.trim()||''))};
  }
  function visibility(hidden:boolean){
    for(const prop of ['hidden','visibilityState']){
      if(hidden)Object.defineProperty(document,prop,{value:prop==='hidden'?true:'hidden',configurable:true});
      else Reflect.deleteProperty(document,prop);
    }
    window.dispatchEvent(new Event(hidden?'blur':'focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  }
  async function snapshot(known:Key[],readPlayer:boolean){
    const entries:Entry[]=[];
    function add(kind:Entry['kind'],key:string,val:any){
      if(entries.length>=90||key.length>120)return;
      const value=typeof val==='string'?val:JSON.stringify(val);
      if(value?.length<=8192)entries.push({kind,key,value});
    }
    for(let i=0;i<Math.min(localStorage.length,50);i++){
      const key=localStorage.key(i);
      if(key&&/best|record|progress|level|score|save|coins|stars|high|рекорд|уровень/i.test(key))
        add('localStorage',key,localStorage.getItem(key));
    }
    let playerRead=false;
    if(readPlayer&&typeof player?.getData==='function'){
      try{
        const obj=await player.getData();
        for(const k of Object.keys(obj||{}).slice(0,20))add('SDK',k,obj[k]);
        playerRead=true;
      }catch{}
    }
    const unavailable:string[]=[];
    if(known.length){
      const list=await indexedDB.databases();
      for(const k of known){
        const key=k.db+'/'+k.store+'/'+k.id;
        if(!list.some(d=>d.name===k.db))continue;
        await new Promise<void>(ok=>{
          const req=indexedDB.open(k.db);
          const fail=()=>{unavailable.push(key);ok()};
          req.onerror=fail;req.onblocked=fail;
          req.onupgradeneeded=()=>req.transaction?.abort();
          req.onsuccess=()=>{
            const db=req.result;
            try{
              if(!db.objectStoreNames.contains(k.store)){ok();return}
              const get=db.transaction(k.store).objectStore(k.store).get(k.id);
              get.onerror=fail;
              get.onsuccess=()=>{if(get.result!==undefined)add('IndexedDB',key,get.result);ok()};
            }catch{fail()}finally{db.close()}
          };
        });
      }
    }
    return {entries,playerRead,unavailable};
  }
  const trace={sdk,signal,visibility,snapshot,info:()=>({language,keys,ads})};
  Object.defineProperty(window,'__gcActivity',{value:trace});
  return trace;
}

export async function menuInfo(page:Page,a:Activity){
  const menu=await page.evaluate(()=>{
    const text=document.body.innerText.slice(0,1500);
    const cyr=(text.match(/[а-яё]/gi)||[]).length,lat=(text.match(/[a-z]/gi)||[]).length;
    const login=Array.from(document.querySelectorAll('button,a,[role=button]')).find(el=>el.checkVisibility()&&
      /(?:войти|вход|sign in|log in).{0,25}(?:google|vk|facebook)/i.test(el.textContent||''));
    return {language:window.__gcActivity?.info().language,html:document.documentElement.lang.split('-')[0].toLowerCase().slice(0,10),
      words:cyr>=12&&cyr>lat*3?'ru':lat>=12&&lat>cyr*3?'latin':'',login:login?.textContent?.trim().slice(0,90)};
  });
  Object.assign(a,menu);
}

export async function behavior(page:Page,a:Activity,mock:boolean){
  const read=()=>page.evaluate(()=>window.__gcActivity!.signal());
  if(a.started){
    const before=await read();
    // A synthetic visibility transition leaves Chromium timers running, making a missing handler observable.
    await page.evaluate(()=>window.__gcActivity!.visibility(true));
    await page.waitForTimeout(480);
    const hidden=await read();
    await page.evaluate(()=>window.__gcActivity!.visibility(false));
    await page.waitForTimeout(220);
    a.pause={before,hidden,resumed:await read(),mode:'synthetic visibilitychange + blur'};
  }
  const info=await page.evaluate(()=>window.__gcActivity!.info());
  a.ads=info.ads;
  if(!a.language)a.language=info.language;
  const snapshot=async()=>{
    let timer:NodeJS.Timeout|undefined;
    try{return await Promise.race([
      page.evaluate(({keys,mock})=>window.__gcActivity!.snapshot(keys,mock),{keys:info.keys,mock}),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Таймаут чтения сохранений')),1800)})
    ])}finally{clearTimeout(timer)}
  };
  const first=await snapshot();
  a.writes=first.entries.length;
  if(!a.writes)return;
  const url=page.url();
  await page.reload({timeout:6000,waitUntil:'load'});
  await page.waitForTimeout(1150);
  if(url!==page.url())throw Error('После перезагрузки адрес изменился');
  const last=await snapshot();
  a.reloaded=true;
  for(const {key,kind,value} of first.entries){
    const other=last.entries.find(e=>e.kind===kind&&e.key===key);
    const result=kind==='SDK'&&!last.playerRead||kind==='IndexedDB'&&last.unavailable.includes(key)?'unavailable':
      !other?'missing':value===other.value?'same':Number(value)>0&&other.value==='0'?'reset':'different';
    a.storage.push({kind,key,result});
  }
}
export async function rotate(page:Page,a:Activity,path:string){
  const before=await page.evaluate(measure);
  await page.setViewportSize({width:720,height:375});
  await page.waitForTimeout(480);
  const first=await page.evaluate(measure);
  await page.waitForTimeout(180);
  const after=await page.evaluate(measure);
  const outside=(m:typeof before)=>m.controls.filter(c=>c.box.x+c.box.width<=0||c.box.x>=m.width||
    c.box.y+c.box.height<=0||c.box.y>=m.height).map(c=>c.target);
  const prev=outside(before),once=outside(first);
  const visible=before.controls.map(c=>c.target).filter(t=>!prev.includes(t));
  a.rotation={before:visible,after:after.controls.map(c=>c.target),
    outside:outside(after).filter(t=>visible.includes(t)&&once.includes(t)),screenshot:false,
    partial:before.partial||first.partial||after.partial||after.width<=after.height};
  await page.screenshot({path:path+'.wide.png',timeout:1800});
  a.rotation.screenshot=true;
}
export function activityError(a:Activity,e:unknown){a.error=brief(e)}
