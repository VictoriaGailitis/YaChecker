import type { Box } from './model.ts';

export type Label={text:string;box:Box;source?:string};
export type Surface={
  key:string;kind:string;box:Box;visible:Box;hidden:boolean;size:[number,number];
  intercepted:number;blockers:string[];attempts:string[];events:string[];calls:Record<string,number>;
  texts:Label[];partial?:boolean;deviation?:number;unsupported?:boolean;
};
export type Sample={surfaces:Surface[];partial:boolean;cssWidth?:number;cssHeight?:number};
declare global { interface Window { __gcSurfaces?:()=>Sample } }

// Injected before scripts. Observe requests for contexts without creating a context ourselves.
export function installGraphicsProbe(){
  type Trace=Pick<Surface,'kind'|'attempts'|'events'|'calls'|'texts'|'partial'>;
  const traces=new WeakMap<HTMLCanvasElement,Trace>();
  const watched=new WeakSet<HTMLCanvasElement>();
  function trace(c:HTMLCanvasElement):Trace{
    let t=traces.get(c);
    if(!t){
      t={kind:'unknown',attempts:[],events:[],calls:{},texts:[]};
      traces.set(c,t);
    }
    return t;
  }
  const proto=HTMLCanvasElement.prototype;
  const original=proto.getContext;
  proto.getContext=function(this:HTMLCanvasElement,...args:Parameters<typeof original>){
    const id=args[0];
    const t=trace(this);
    if(!watched.has(this)){
      watched.add(this);
      for(const type of ['webglcontextcreationerror','webglcontextlost','webglcontextrestored']){
        this.addEventListener(type,e=>{
          if(!e.isTrusted||t.events.length>=16)return;
          t.events.push(type+' @ '+Math.round(performance.now())+' ms '+((e as WebGLContextEvent).statusMessage||'').slice(0,100));
        });
      }
    }
    const ctx=Reflect.apply(original,this,args);
    if(typeof id==='string'){
      if(ctx)t.kind=id.toLowerCase().replace('experimental-webgl','webgl').slice(0,30);
      const record=id.slice(0,30)+(ctx?' ok':' null');
      if(t.attempts.length<10&&!t.attempts.includes(record))t.attempts.push(record);
    }
    return ctx;
  } as typeof original;

  const drawing=CanvasRenderingContext2D.prototype;
  const metrics=drawing.measureText;
  let tracesLeft=40;
  for(const op of ['fillText','strokeText','fillRect','clearRect','drawImage','reset'] as const){
    const fn=drawing[op];
    if(!fn)continue;
    Object.defineProperty(drawing,op,{...Object.getOwnPropertyDescriptor(drawing,op),value:function(this:CanvasRenderingContext2D,...args:unknown[]){
      const result=Reflect.apply(fn,this,args);
      try{
        const c=this.canvas,t=traces.get(c);
        if(!t)return result;
        t.calls[op]=(t.calls[op]||0)+1;
        if(op==='reset'){t.texts=[];t.partial=false}
        if(op==='drawImage'||!c.width||!c.height)return result;
        const m=this.getTransform();
        if(op==='clearRect'||op==='fillRect'){
          if(t.texts.length&&m.b===0&&m.c===0&&(op==='clearRect'||this.globalAlpha===1)){
            const [x,y,w,h]=args as number[];
            const left=x*m.a+m.e,top=y*m.d+m.f;
            if(left<=0&&top<=0&&left+w*m.a>=c.width&&top+h*m.d>=c.height){
              t.texts=[];t.partial=false;
            }else if(op==='clearRect'){
              t.texts=t.texts.filter(({box:b})=>b.x+b.width<=left||b.x>=left+w*m.a||b.y+b.height<=top||b.y>=top+h*m.d);
            }
          }
          return result;
        }
        if(op!=='strokeText'&&op!=='fillText')return result;
        if(!this.globalAlpha||typeof args[0]!=='string'||!args[0].trim())return result;
        if(t.texts.length>=64){t.partial=true;return result}
        const [text,x,y,max]=args as [string,number,number,number?];
        const bounds=metrics.call(this,text);
        const ratio=max&&max>0&&max<bounds.width?max/bounds.width:1;
        const xs:number[]=[],ys:number[]=[];
        for(const u of [x-bounds.actualBoundingBoxLeft*ratio,x+bounds.actualBoundingBoxRight*ratio]){
          for(const v of [y-bounds.actualBoundingBoxAscent,y+bounds.actualBoundingBoxDescent]){
            xs.push(m.a*u+m.c*v+m.e);ys.push(m.b*u+m.d*v+m.f);
          }
        }
        const box={x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};
        if(!Object.values(box).every(Number.isFinite)||box.width<=0||box.height<=0)return result;
        const label=text.slice(0,100);
        if(t.texts.some(e=>e.text===label&&e.box.x===box.x&&e.box.y===box.y))return result;
        let source:string|undefined;
        if(tracesLeft>0&&(box.x<0||box.y<0||box.x+box.width>c.width||box.y+box.height>c.height)){
          tracesLeft--;
          source=new Error().stack?.split('\n').find(s=>s.includes(location.origin+'/'))?.trim().replaceAll(location.origin,'').slice(0,200);
        }
        t.texts.push({text:label,box,source});
      }catch{/* Instrumentation must not abort a draw call. */}
      return result;
    }});
  }
  // Setting a buffer dimension clears the bitmap, even when the value is unchanged.
  for(const name of ['width','height']){
    const d=Object.getOwnPropertyDescriptor(proto,name);
    if(d?.set)Object.defineProperty(proto,name,{...d,set(this:HTMLCanvasElement,v:number){
      d.set!.call(this,v);
      const t=traces.get(this);
      if(t){t.texts=[];t.partial=false}
    }});
  }

  const snapshot=():Sample=>{
    const all=document.querySelectorAll('canvas');
    const surfaces:Surface[]=[];
    const W=window.visualViewport?.width||innerWidth,H=window.visualViewport?.height||innerHeight;
    for(const [index,c] of Array.from(all).slice(0,8).entries()){
      const t=trace(c),rect=c.getBoundingClientRect(),css=getComputedStyle(c);
      const key=c.id?'#'+CSS.escape(c.id).slice(0,100):'canvas['+index+']';
      const sx=rect.width/(c.offsetWidth||1),sy=rect.height/(c.offsetHeight||1);
      const x=rect.x+(c.clientLeft+parseFloat(css.paddingLeft))*sx,y=rect.y+(c.clientTop+parseFloat(css.paddingTop))*sy;
      const width=Math.max(0,c.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight))*sx;
      const height=Math.max(0,c.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom))*sy;
      const box={x,y,width,height};
      let left=Math.max(x,0),top=Math.max(y,0),right=Math.min(x+width,W),bottom=Math.min(y+height,H);
      let unsupported=false;
      for(let p:Element|null=c;p;p=p.parentElement){
        const style=getComputedStyle(p);
        if(style.transform!=='none'){
          const m=new DOMMatrix(style.transform);
          if(!m.is2D||m.b||m.c||m.a<0||m.d<0)unsupported=true;
        }
        if(p===c)continue;
        const r=p.getBoundingClientRect();
        if(style.overflowX!=='visible'){left=Math.max(left,r.left);right=Math.min(right,r.right)}
        if(style.overflowY!=='visible'){top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom)}
      }
      const visible={x:left,y:top,width:Math.max(0,right-left),height:Math.max(0,bottom-top)};
      const hidden=!width||!height||!c.width||!c.height||!c.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
      let intercepted=0;
      const blockers=new Set<string>();
      if(!hidden&&visible.width&&visible.height){
        for(let i=0;i<5;i++)for(let j=0;j<5;j++){
          const el=document.elementFromPoint(left+visible.width*(i+.5)/5,top+visible.height*(j+.5)/5);
          if(el&&el!==c&&!el.contains(c)){
            intercepted++;
            blockers.add((el.id?'#'+el.id:el.localName).slice(0,100));
          }
        }
      }
      const texts=t.texts.map(({text,box:b,source})=>({text,source,box:{
        x:x+b.x*width/(c.width||1),y:y+b.y*height/(c.height||1),
        width:b.width*width/(c.width||1),height:b.height*height/(c.height||1)
      }}));
      surfaces.push({...t,key,box,visible,hidden,unsupported,size:[c.width,c.height],intercepted,
        blockers:[...blockers].slice(0,5),texts});
    }
    return {surfaces,partial:all.length>8,cssWidth:W,cssHeight:H};
  };
  Object.defineProperty(window,'__gcSurfaces',{value:snapshot});
}

export function takeSample():Sample{
  return window.__gcSurfaces?.()??{surfaces:[],partial:true};
}
