import {defineRule,type Evaluation,type Finding} from './engine.ts';
import type {Control,Facts} from './facts.ts';

function clipped({box:b,bounds:[left,top,right,bottom]}:Control){
  return b.x<left-2||b.x+b.width>right+2||b.y<top-2||b.y+b.height>bottom+2;
}
function controls(test:(c:Control)=>string|undefined){
  return ({first,last,view,width,height}:Facts['dom']):Evaluation=>{
    const hits:Finding[]=[],tested:string[]=[];
    let reason:string|undefined;
    for(const c of last.controls){
      const old=first.controls.find(p=>p.target===c.target);
      const detail=test(c);
      if(!old||Boolean(test(old))!==Boolean(detail)){reason='Не удалось повторить замер';continue}
      const target=view+'|'+c.target;
      tested.push(target);
      if(!detail)continue;
      const b=c.box,sx=width/last.width,sy=height/last.height;
      const bounds='x '+Math.round(b.x)+', y '+Math.round(b.y)+' · '+Math.round(b.width)+' × '+Math.round(b.height)+' CSS px';
      hits.push({target,view,location:c.target+' · '+width+' × '+height,evidence:bounds+' · '+detail,
        box:{x:b.x*sx,y:b.y*sy,width:b.width*sx,height:b.height*sy}});
    }
    if(!last.controls.length)reason='Нет видимых DOM-кнопок или ссылок · '+view;
    return {hits,tested,reason};
  };
}
function layout(id:string,title:string,method:string,fix:string,rule:string,evaluate:(fact:Facts['dom'])=>Evaluation,version=1){
  return defineRule<'dom'>({id,version,source:'dom',group:'layout',review:false,title,method,fix,rule,evaluate,
    verify:'Откройте тот же экран при указанном размере. Проверьте доступность элемента и повторите проверку.'});
}
export const domRules=[
  layout('layout.clipped','Элемент обрезан','Chromium сравнивает границы элемента с экраном и контейнерами.',
    'Проверьте размеры, отступы, transform и overflow у родительских блоков.','1.10.1',
    controls(c=>clipped(c)?'видимая область ['+c.bounds.map(Math.round).join(', ')+']':undefined)),
  layout('layout.scroll','Страница прокручивается','Chromium измеряет доступную прокрутку документа по обеим осям.',
    'Адаптируйте размеры игрового поля и отступы к окну. Сохраните доступность всех кнопок.','1.10.2',
    ({view,width,height,first,last})=>{
      const scrolling=({dx,dy}:typeof first)=>dx>2||dy>2;
      if(scrolling(first)!==scrolling(last))return {reason:'Не удалось повторить замер'};
      const target=view+'|document';
      return {tested:[target],hits:scrolling(last)?[{target,view,location:'document · '+width+' × '+height,
        evidence:'Прокрутка по X · '+last.dx+' px, по Y · '+last.dy+' px'}]:[]};
    }),
  layout('layout.covered','Элемент перекрыт','Chromium проверяет, какой элемент принимает нажатие в пяти точках.',
    'Проверьте порядок слоёв и область перекрытия. Для декоративной накладки рассмотрите pointer-events: none.','1.10.3',
    controls(c=>!clipped(c)&&c.receivers.every(Boolean)?'5 из 5 точек перекрыты · '+[...new Set(c.receivers)].join(', '):undefined))
];
