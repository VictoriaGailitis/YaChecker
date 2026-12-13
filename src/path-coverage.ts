import sharp from 'sharp';
import type {Paths} from './paths.ts';

// A coarse, local fingerprint for canvases with unchanged headings and button labels.
// This is a veto on mismatched replays, never positive evidence that a bug was fixed.
export async function canvasStamp(png:Buffer){
  const data=await sharp(png).resize(12,8,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
  return data.toString('base64');
}
export function sameCanvas(a:string,b:string){
  const x=Buffer.from(a,'base64'),y=Buffer.from(b,'base64');
  if(x.length!==288||y.length!==288)return false;
  let changed=0;
  for(let i=0;i<x.length;i+=3){
    if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>96)changed++;
  }
  return changed<=9;
}
export function canvasMismatch(old:(string|null)[]|undefined,current:(string|null)[]|undefined){
  return old?.some((stamp,i)=>stamp&&(!current?.[i]||!sameCanvas(stamp,current[i]!)));
}

export type ActionInfo={key:string;label:string};
export type Result=ActionInfo&{from:number;state:'confirmed'|'uncertain'|'fault'|'untried';path?:string;reason?:string};
export type Coverage={
  actions:Result[];confirmed:number;untried:number;uncertain:number;faults:number;
  depth:number;limit:number;ignored:number;unnamed:number;partial:number;
};

// An action is a semantic key on a particular screen. Counting paths instead
// would inflate coverage each time the browser reopens a menu or follows a cycle.
export function summarizePaths(g:Paths,limit:number):Coverage{
  const actions:Result[]=[];
  let ignored=0,unnamed=0,partial=0;
  for(const node of g.nodes){
    ignored+=node.ignored||0;
    unnamed+=node.unnamed;
    if(node.partial)partial++;
    for(const item of node.actions||[]){
      const reached=g.edges.filter(e=>e.from===node.id&&e.keys.at(-1)===item.key);
      const failure=reached.find(e=>e.faults.length);
      const uncertain=reached.find(e=>e.incomplete||!e.confirmed);
      const edge=failure||uncertain||reached[0];
      const path=edge?.keys.join('/');
      const stop=g.stops.find(s=>s.from===node.id&&s.key===item.key);
      const state=failure?'fault':uncertain?'uncertain':edge?'confirmed':'untried';
      const parent=g.edges.filter(e=>e.to===node.id);
      const reason=failure?failure.faults.join(', '):uncertain?uncertain.incomplete||'Неясная реакция':edge?undefined:
        stop?.reason||g.limited||
        (node.id!==0&&parent.length&&parent.every(e=>e.faults.length||e.incomplete||!e.confirmed)?'Ветка прервана после перехода':
        node.id!==0&&parent.length&&parent.every(e=>e.keys.length>=limit)?'Предел глубины':
        'Повтор состояния или действие вне бюджета');
      actions.push({...item,from:node.id,state,path,reason});
    }
  }
  const count=(state:Result['state'])=>actions.filter(a=>a.state===state).length;
  return {actions,confirmed:count('confirmed'),faults:count('fault'),untried:count('untried'),
    uncertain:count('uncertain'),ignored,unnamed,partial,depth:Math.max(0,...g.edges.map(e=>e.keys.length)),limit};
}
