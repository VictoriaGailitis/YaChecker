import type {Page} from 'playwright-core';
import {limits,type Observation} from './model.ts';

// Correlate network responses with Chromium's own script initiator. Never infer
// a repair from a URL disappearing, an unrelated 2xx or a shared loader loop.
export async function trackRequests(page:Page,origin:string){
  const session=await page.context().newCDPSession(page);
  const byURL=new Map<string,string|null>();
  const bySite=new Map<string,string|null>();
  let overflow=false;
  session.on('Network.requestWillBeSent',({request,initiator,type})=>{
    if(type!=='Fetch'&&type!=='XHR'||!request.url.startsWith(origin+'/'))return;
    if(byURL.size>=limits.maxEvents||bySite.size>=limits.maxEvents){overflow=true;return}
    const frame=initiator.stack?.callFrames[0];
    const url=request.url.slice(origin.length);
    const site=frame?.url.startsWith(origin+'/')&&request.method==='GET'
      ? (frame.url.slice(origin.length+1)||'index.html')+':'+(frame.lineNumber+1)+':'+(frame.columnNumber+1)
      : null;
    byURL.set(url,byURL.has(url)?null:site);
    if(site)bySite.set(site,bySite.has(site)?null:url);
  });
  await session.send('Network.enable',{maxTotalBufferSize:0,maxResourceBufferSize:0});
  return (events:Observation[])=>{
    if(overflow)return;
    for(const e of events){
      if(!e.url||!['fetch','xhr'].includes(e.kind||''))continue;
      const site=byURL.get(e.url);
      if(site&&bySite.get(site)===e.url){
        e.location=site;
        e.target=e.kind+'@'+site;
      }
    }
  };
}

export function mergeMobile(desktop:Observation[],mobile:Observation[]){
  const key=(e:Observation)=>JSON.stringify([e.type,e.url,e.status,e.reason,e.message,e.stack,e.target,e.phase]);
  const groups=new Map<string,Observation[]>();
  for(const event of desktop){
    const id=key(event);
    const group=groups.get(id)??[];
    group.push(event);
    groups.set(id,group);
  }
  for(const event of mobile){
    // SDK milestones belong to a single page. Do not complete desktop
    // initialization with a ready() signal from another browser context.
    if(event.type==='sdk'&&event.phase!=='rejected'||event.type==='action'||event.type==='console')continue;
    const same=groups.get(key(event))?.shift();
    if(same){same.bothViews=true;continue}
    if(desktop.length>=limits.maxEvents)return false;
    desktop.push({...event,view:'mobile'});
  }
  return true;
}
