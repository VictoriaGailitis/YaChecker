import {ancestor} from 'acorn-walk';
import type {Node} from 'acorn';
import {defineRule} from './engine.ts';
import type {Activity} from './deep.ts';
import {brief,type Analysis} from './model.ts';
import {decide,type Answer} from './context-model.ts';
import type {Route} from './call-graph.ts';

const topics={
  storage:['Запись прогресса','Прогресс безусловно стирается или обнуляется при открытии игры.',
    'Значение задаётся только при отсутствии сохранения, сохраняется достигнутый результат или сброс запрошен игроком.',
    'Проверьте начальное значение, затем заработайте очки, перезагрузите игру и сравните прогресс.'],
  redirect:['Переход на другой сайт','Игра автоматически перенаправляет пользователя на внешний сайт.',
    'Игрок сам выбирает переход по отдельной ссылке или выполняется локальная навигация.',
    'Проверьте, можно ли продолжать игру без перехода на другой сайт.'],
  login:['Сторонний вход','Сторонняя авторизация обязательна для начала игры.',
    'Вход необязателен, можно начать без него.',
    'Запустите игру без авторизации и проверьте доступность старта.'],
  webgl:['Обработка WebGL','Результат getContext используется без проверки на null.',
    'При отсутствии WebGL есть проверка и запасной режим или сообщение.',
    'Проверьте поведение при недоступности WebGL.'],
  ads:['Реклама и пауза','Игра продолжает идти при показе рекламы.',
    'Игра ставится на паузу перед показом и затем возобновляется.',
    'Проверьте паузу, закрытие и ошибку рекламного вызова.'],
  audio:['Фоновый звук','Звук явно продолжает играть при скрытии вкладки.',
    'При скрытии игра останавливает или приглушает звук.',
    'Сверьте звук при скрытии вкладки и возвращении в игру.']
};
type Kind=keyof typeof topics;
export function question({kind,api,code}:Pick<Candidate,'kind'|'api'|'code'>){
  return {api,code,risk:topics[kind][1],safe:topics[kind][2]};
}
export type Candidate={kind:Kind;file:string;location:string;target:string;key?:string;api:string;code:string};
export type ContextRow=Omit<Candidate,'code'>&Answer&{observation?:string;route?:Route};
export type Context={rows:ContextRow[];reason?:string;durationMs:number;model:string};
function classify(api:string,arg:string,call:string):Kind|undefined{
  if(/^(localStorage|sessionStorage)\.(clear|removeItem|setItem)$/.test(api)&&
    (!api.endsWith('setItem')||/,\s*(?:["']?0["']?|null|false|""|'')\s*\)$/.test(call)))return 'storage';
  if(['location','location.href','location.assign','location.replace','open'].includes(api))return 'redirect';
  if(/\.getContext$/.test(api)&&/^(webgl2?|experimental-webgl)$/.test(arg))return 'webgl';
  if(/^(FB\.login|VK\.Auth\.login|google\.accounts\.id\.prompt|gapi\.auth2.*\.signIn)$/.test(api))return 'login';
  if(/\.(showFullscreenAdv|showRewardedVideo)$/.test(api))return 'ads';
  if(/^(webkit)?AudioContext$/.test(api)||/\.play$/.test(api))return 'audio';
}
export class ContextCollector{
  items:Candidate[]=[];
  limited=false;
  collect(file:string,tree:Node,text:string,line:number,col:number){
    const visit=(n:Node,_:unknown,stack:Node[])=>{
      const call=text.slice(n.start,Math.min(n.end,n.start+260));
      const api=call.match(/^([\w$.]+)\s*(?:\(|=)/)?.[1]?.replace(/^(window|self|globalThis)\./,'');
      if(!api)return;
      const arg=call.match(/\(\s*["']([^"']{1,96})["']/)?.[1]||'';
      const kind=classify(api,arg,call);
      if(!kind)return;
      const p=n.loc!.start;
      const location=file+':'+(line+p.line-1)+':'+(p.column+(p.line===1?col:1));
      if(this.items.some(c=>c.location===location&&c.api===api))return;
      if(this.items.length>=6){this.limited=true;return}
      const outer=stack.find(a=>/Function/.test(a.type)&&a.end-a.start<=840);
      const segment=outer&&text.length>840?text.slice(outer.start,outer.end):text.slice(Math.max(0,n.start-400),n.start+440);
      const code=segment.replace(/((?:token|password|secret|apiKey)\s*[:=]\s*["'])[^"']+/gi,'$1…');
      const key=kind==='storage'?arg:undefined;
      const ordinal=this.items.filter(c=>c.file===file&&c.api===api&&c.key===key).length;
      this.items.push({kind,key,file,location,
        code,api,target:JSON.stringify([file,kind,api,key,ordinal])});
    };
    ancestor(tree,{CallExpression:visit,AssignmentExpression:visit,NewExpression:(n,s,stack)=>{
      visit({...n,start:n.callee.start,loc:n.callee.loc},s,stack);
    }});
  }
}
export function linkedQuestion(item:Candidate,route?:Route){
  if(!route?.linked||route.api!==item.api||route.location!==item.location)return question(item);
  // Never truncate the candidate to fit a trace. The report still shows long routes.
  const trace='\n// Возможная цепочка: '+route.path+' '+route.conditions.join(', ');
  return question({...item,code:item.code.length+trace.length<=840?item.code+trace:item.code});
}
export async function analyzeContext(input:ContextCollector,analysis:Analysis,activity?:Activity):Promise<Context>{
  const start=Date.now();
  const rows:ContextRow[]=input.items.map(({code,...row})=>{ 
    const observed=row.kind==='storage'&&row.api.startsWith('localStorage.')&&row.key?
      activity?.storage.find(s=>s.key===row.key&&s.kind==='localStorage'):undefined;
    const route=analysis.callGraph?.routes.find(t=>t.location===row.location&&t.api===row.api);
    return {...row,observation:observed?.result,route};
  });
  let reason=input.limited?'Лимит 6 фрагментов':analysis.limitations[0];
  if(rows.length)try{
    const answers=await decide(input.items.map((item,i)=>linkedQuestion(item,rows[i].route)));
    rows.forEach((row,i)=>Object.assign(row,answers[i]));
  }catch(e){reason=brief(e)}
  return {rows,reason,durationMs:Date.now()-start,model:'T-Decision 1 · 0.8B Q4_K_M'};
}
export const contextRules=(Object.keys(topics) as Kind[]).map(kind=>{
  const [title,risk,,action]=topics[kind];
  return defineRule<'context'>({source:'context',group:'context',id:'context.'+kind,version:1,review:true,
    title:title+' · гипотеза ИИ',method:'Acorn выделяет вызов и контекст, локальная T-Decision оценивает гипотезу «'+risk+'»',
    fix:action,verify:'Сверьте условия вызова в исходниках и повторите сценарий в Chromium.',
    evaluate:f=>{
      const rows=f.rows.filter(row=>row.kind===kind);
      const unclear=rows.filter(r=>!r.choice||r.choice==='unclear');
      const conflict=rows.some(r=>r.observation==='reset'&&r.choice!=='risk');
      const reason=f.reason||(conflict?'Chromium зафиксировал сброс, который модель не отметила':unclear.length?'Недостаточно контекста или нет ответа · '+unclear.length:
        !rows.length?'Подходящий вызов не найден':undefined);
      return {reason,state:!rows.length?'skipped':rows.every(r=>!r.choice)?'interrupted':undefined,
        hits:rows.filter(r=>r.choice==='risk').map(r=>({
          target:r.target,location:r.location,file:r.file,
          evidence:r.api+' · '+risk+' Это предположение модели.'+(r.observation?' Наблюдение после перезагрузки · '+r.observation:'')+
            (r.route?.linked?' Возможная цепочка · '+r.route.path+' '+r.route.conditions.join(', '):'')
        }))};
    }});
});
