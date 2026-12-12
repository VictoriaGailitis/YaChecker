import {screens,type Box} from './model.ts';
import {defineRule} from './engine.ts';
import type { Surface,Label } from './graphics-probe.ts';

type Hit={detail:string;key?:string;box?:Box};
type Result={hits?:Hit[];tested?:string[];reason?:string};
type Rule={
  version?:number;
  title:string;method:string;fix:string;rule?:string;review?:boolean;
  applies?:(s:Surface)=>boolean;
  evaluate:(before:Surface,current:Surface)=>Result;
};
function define(rule:Rule){
  return {group:'graphics' as const,review:false,rule:undefined as string|undefined,
    verify:'Повторите проверку на том же экране и сравните снимки и измерения.',...rule};
}
const rect=(b:Box)=>[b.x,b.y,b.width,b.height].map(Math.round).join(', ');
const ratio=(s:Surface)=>s.box.width*s.size[1]/(s.box.height*s.size[0]);
const overflow=(b:Box,v:Box)=>Math.max(v.x-b.x,v.y-b.y,b.x+b.width-v.x-v.width,b.y+b.height-v.y-v.height);
const isGL=(s:Surface)=>s.kind.startsWith('webgl');
const requestedGL=(s:Surface)=>isGL(s)||s.attempts.some(a=>/^(experimental-)?webgl2? /.test(a));
function stable(a:boolean,b:boolean,detail:string):Result{
  return a!==b?{reason:'Признак менялся между замерами'}:b?{hits:[{detail}]}:{};
}
function geometry(s:Surface){
  if(s.hidden)return 'Полотно скрыто или размер нулевой';
  if(s.unsupported)return 'Сложная трансформация CSS';
}
function outside(t:Label,s:Surface){return overflow(t.box,s.box)>2}
const lost=(s:Surface)=>s.events.some(e=>e.startsWith('webglcontextlost'));
const uniform=(a:Surface,b:Surface)=>a.deviation!=null&&b.deviation!=null&&a.deviation<2&&b.deviation<2;
export const graphicsRules={
  'canvas.hidden':define({
    title:'Полотно скрыто или имеет нулевой размер',review:true,
    method:'Сверяем размер буфера, размеры CSS и видимость с учётом родительских элементов.',
    fix:'Убедитесь, что это игровое поле. Если оно должно быть видно, проверьте CSS и размеры буфера.',
    evaluate:(a,b)=>stable(a.hidden,b.hidden,'Буфер '+b.size.join(' × ')+' · x, y, ширина, высота · '+rect(b.box))
  }),
  'canvas.clipped':define({
    title:'Игровое поле выходит за границы',rule:'1.10.1',
    method:'Сравниваем границы полотна с окном и обрезающими контейнерами. Допуск 2 CSS-пикселя.',
    fix:'Сверьте размеры canvas и контейнера при изменении окна. Проверьте overflow, масштаб и отступы.',
    evaluate:(a,b)=>geometry(a)||geometry(b)?{reason:geometry(a)||geometry(b)}:
      stable(overflow(a.box,a.visible)>2,overflow(b.box,b.visible)>2,
        'Поле ['+rect(b.box)+'] · видно ['+rect(b.visible)+'] CSS px')
  }),
  'canvas.overlay':define({
    title:'HTML-слой перехватывает нажатия',rule:'1.10.3',review:true,
    method:'Проверяем 25 точек видимой части canvas. Сигнал возникает при перехвате минимум пяти точек.',
    fix:'Проверьте, нужна ли накладка. У декоративных слоёв отключите перехват через pointer-events.',
    evaluate:(a,b)=>geometry(a)||geometry(b)||!b.visible.width||!b.visible.height?{reason:'Нет доступного поля для замера'}:
      stable(a.intercepted>=5,b.intercepted>=5,b.intercepted+' из 25 точек · '+b.blockers.join(', '))
  }),
  'canvas.aspect':define({
    title:'Изменены пропорции полотна',review:true,
    method:'Сравниваем соотношение сторон буфера и области CSS. Порог отклонения 5%.',
    fix:'Синхронизируйте размеры при resize. Проверьте, компенсирует ли рендерер растяжение.',
    evaluate:(a,b)=>geometry(a)||geometry(b)?{reason:geometry(a)||geometry(b)}:
      stable(Math.abs(ratio(a)-1)>.05,Math.abs(ratio(b)-1)>.05,
        'Буфер '+b.size.join(' × ')+' · на экране '+Math.round(b.box.width)+' × '+Math.round(b.box.height))
  }),
  'canvas.text_clipped':define({
    title:'Текст выходит за границы игрового поля',rule:'1.10.1',review:true,
    method:'Сопоставляем метрики fillText и strokeText с трансформацией контекста и границами самого полотна в двух замерах.',
    fix:'Сверьте точку привязки текста, масштаб и доступное место. Учитывайте ширину надписи после локализации.',
    applies:s=>s.kind==='2d',
    evaluate(a,b){
      if(geometry(a)||geometry(b)||a.partial||b.partial)return {reason:geometry(a)||geometry(b)||'Лимит надписей'};
      if(!b.texts.length)return {reason:'Текст через fillText или strokeText не наблюдался'};
      const hits:Hit[]=[],tested:string[]=[];
      for(const t of b.texts){
        const previous=a.texts.find(p=>p.text===t.text&&Math.abs(p.box.x-t.box.x)<=2&&Math.abs(p.box.y-t.box.y)<=2);
        if(!previous||outside(previous,a)!==outside(t,b))continue;
        tested.push(t.text);
        if(outside(t,b))hits.push({key:t.text,box:t.box,detail:'«'+t.text+'» · ['+rect(t.box)+'] · выход на '+
          Math.ceil(overflow(t.box,b.box))+' CSS px'+(t.source?'\n'+t.source:'')});
      }
      return {hits,tested,reason:tested.length!==b.texts.length?'Часть надписей менялась между замерами':undefined};
    }
  }),
  'webgl.init':define({
    title:'Не удалось создать контекст WebGL',review:true,
    method:'Наблюдаем реальные запросы контекста. Успешный переход на другой рендерер учитывается отдельно.',
    fix:'Проверьте поддержку WebGL в окружении и резервный режим отрисовки. Причина может зависеть от драйвера.',
    applies:requestedGL,
    evaluate:(a,b)=>stable(a.kind==='unknown',b.kind==='unknown',[...b.attempts,...b.events].join(' · '))
  }),
  'webgl.context_lost':define({
    title:'Потерян контекст WebGL',
    method:'Записываем события потери и восстановления графического контекста, включая время от загрузки.',
    fix:'Проверьте обработку webglcontextlost и восстановление ресурсов при webglcontextrestored. Повторите на другом устройстве.',
    applies:isGL,
    evaluate:(a,b)=>lost(b)?{hits:[{detail:b.events.join('\n')+(uniform(a,b)?'\nПосле потери контекста оба кадра почти одноцветны.':'')}]}:{}
  }),
  'canvas.blank':define({
    title:'Два почти одноцветных кадра',review:true,
    method:'Sharp измеряет разброс RGB видимой части игрового поля на двух снимках. Одноцветная заставка может быть намеренной.',
    fix:'Проверьте кадр после загрузки, отрисовку первого экрана и ошибки загрузки текстур.',
    evaluate:(a,b)=>a.deviation==null||b.deviation==null?{reason:'Недостаточно кадров видимой области'}:
      uniform(a,b)&&lost(b)?{reason:'Одноцветные кадры учтены в карточке потери контекста'}:
      uniform(a,b)?{hits:[{detail:'Максимальное стандартное отклонение RGB · '+a.deviation+' и '+b.deviation+' (шкала 0–255)'}]}:{}
  })
};


// The shared engine handles card creation, versioning and failure isolation.
export const graphicsDefinitions=Object.entries(graphicsRules).map(([id,spec])=>{
  const {applies,evaluate,...meta}=spec;
  return defineRule<'graphics'>({
    id,source:'graphics',version:1,...meta,
    applies:({current})=>!applies||applies(current),
    evaluate({view,before,current}){
      if(!before)return {reason:'Полотно или рендерер изменились'};
      const result=evaluate(before,current);
      const key=(suffix='')=>JSON.stringify([view,current.key,suffix]);
      const {width,height}=screens[view];
      return {reason:result.reason,tested:result.reason?[]:(result.tested||['']).map(key),
        hits:result.hits?.map(h=>({target:key(h.key),view,box:h.box||current.box,
          location:current.key+' · '+current.kind+' · '+width+' × '+height,evidence:h.detail}))};
    }
  });
});
