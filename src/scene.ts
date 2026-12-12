import type {Choice} from './vision.ts';
import type {Box} from './model.ts';

export type Scene={buttons:Choice[];engines:string[];limited?:string;cssWidth:number;cssHeight:number};
declare global {interface Window {__gcScene?:()=>Scene}}

// Injected before scripts. Observe the game's own instances, never instantiate a renderer.
export function observeScenes(){
  const instances=new Set<any>(),pixi=new Set<any>(),seen=new WeakSet<object>();
  function bind(proto:any,methods:string[],targets:Set<any>){
    if(!proto||seen.has(proto))return;
    for(const name of methods){
      const original=proto[name];
      if(typeof original!=='function')continue;
      proto[name]=function(this:any,...args:unknown[]){
        if(targets.size<4)targets.add(this);
        return Reflect.apply(original,this,args);
      };
    }
    seen.add(proto);
  }
  function hook(){
    try{bind((window as any).Phaser?.Game?.prototype,['boot','step'],instances)}catch{}
    try{bind((window as any).PIXI?.Application?.prototype,['init','render'],pixi)}catch{}
  }
  document.addEventListener('load',hook,true);
  window.addEventListener('DOMContentLoaded',hook);
  const visible=(el:Element)=>el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  const snapshot=():Scene=>{
    const buttons:Choice[]=[],engines:string[]=[];
    let limited:string|undefined;
    const add=(label:unknown,b:Box,source:Choice['source'],hit?:boolean)=>{
      if(typeof label!=='string'||!label.trim()||label.length>80||buttons.length>=80)return;
      if(!Object.values(b).every(Number.isFinite)||b.width<2||b.height<2)return;
      buttons.push({label:label.trim(),box:b,source,hit});
    };
    for(const el of Array.from(document.querySelectorAll('button,[role=button],input[type=button]')).slice(0,150)){
      if(!visible(el)||el.matches(':disabled')||el.closest('a,form,[inert],[aria-disabled=true]'))continue;
      const {x,y,width,height}=el.getBoundingClientRect();
      const label=el.getAttribute('aria-label')||(el as HTMLInputElement).value||el.textContent;
      add(label,{x,y,width,height},'DOM',el.contains(document.elementFromPoint(x+width/2,y+height/2)));
    }
    for(const game of instances){
      try{
        if(!game.canvas?.isConnected||!visible(game.canvas))continue;
        engines.push('Phaser');
        const screen=game.canvas.getBoundingClientRect();
        const sx=screen.width/game.scale.gameSize.width,sy=screen.height/game.scale.gameSize.height;
        for(const scene of game.scene.getScenes(true).slice(0,6)){
          const camera=scene.cameras.main;
          if(scene.cameras.cameras.length!==1||camera.rotation||camera.zoom!==1){
            limited='Камера Phaser с поворотом, масштабированием или несколькими видами';continue;
          }
          const inputs=scene.input?._list||[];
          const list=scene.children.list.slice(0,400);
          for(let i=0;i<list.length&&i<400;i++){
            const o=list[i];
            if(!o.visible||o.alpha===0||o.willRender?.(camera)===false)continue;
            if(o.type==='Container'&&list.length<400)list.push(...o.list.slice(0,400-list.length));
            if(typeof o.text!=='string'||typeof o.getBounds!=='function')continue;
            const b=o.getBounds();
            const x=b.x+camera.x-camera.scrollX*o.scrollFactorX,y=b.y+camera.y-camera.scrollY*o.scrollFactorY;
            let hit:boolean|undefined;
            let owner=o;
            while(owner&&!owner.input?.enabled)owner=owner.parentContainer;
            if(owner&&inputs.length<=400){
              const pointer={x:x+b.width/2,y:y+b.height/2,camera};
              const found=game.input.hitTest(pointer,inputs,camera,[]);
              const ordered=scene.input.sortGameObjects(found.slice(),pointer);
              hit=ordered[0]===owner;
            }
            add(o.text,{x:screen.x+x*sx,y:screen.y+y*sy,width:b.width*sx,height:b.height*sy},'Phaser',hit);
          }
        }
      }catch{limited='Объекты Phaser доступны частично'}
    }
    for(const app of pixi){
      try{
        if(!app.canvas?.isConnected||!visible(app.canvas))continue;
        engines.push('PixiJS');
        const screen=app.canvas.getBoundingClientRect();
        const sx=screen.width/app.screen.width,sy=screen.height/app.screen.height;
        const list=[app.stage];
        let examined=0;
        while(list.length&&buttons.length<80&&examined++<400){
          const o=list.pop();
          if(!o?.visible||!o.renderable||o.worldAlpha===0)continue;
          if(o.children?.length)list.push(...o.children.slice(0,Math.max(0,400-list.length)));
          if(typeof o.text!=='string')continue;
          const b=o.getBounds();
          let owner=o,hit:boolean|undefined;
          while(owner&&!owner.isInteractive?.())owner=owner.parent;
          if(owner&&app.renderer.events?.rootBoundary){
            const boundary=app.renderer.events.rootBoundary,root=boundary.rootTarget;
            let found;
            // Pixi fills rootTarget lazily on the first pointer event.
            try{
              boundary.rootTarget=root??app.stage;
              found=boundary.hitTest(b.x+b.width/2,b.y+b.height/2);
            }finally{boundary.rootTarget=root}
            while(found&&found!==owner)found=found.parent;
            hit=found===owner;
          }
          add(o.text,{x:screen.x+b.x*sx,y:screen.y+b.y*sy,width:b.width*sx,height:b.height*sy},'PixiJS',hit);
        }
      }catch{limited='Объекты PixiJS доступны частично'}
    }
    return {buttons,engines,limited,cssWidth:visualViewport?.width||innerWidth,cssHeight:visualViewport?.height||innerHeight};
  };
  Object.defineProperty(window,'__gcScene',{value:snapshot});
}

export function readScene(){
  return window.__gcScene?.();
}
