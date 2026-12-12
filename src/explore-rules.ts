import {defineRule,type Finding,type Rule} from './engine.ts';
import type {Choice} from './vision.ts';
import type {View} from './model.ts';

const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
const target=(view:View,label:string)=>JSON.stringify([view,norm(label)]);
const location=(view:View,label:string)=>label+' · '+(view==='mobile'?'375 × 720':'960 × 660');

function test(id:string,title:string,method:string,fix:string,evaluate:Rule<'explore'>['evaluate']){
  return defineRule<'explore'>({id,version:1,source:'explore',group:'explore',review:true,title,method,fix,
    verify:'Повторите исследование из того же меню и сравните оба экрана.',evaluate});
}
function single(buttons:Choice[],label:string){return buttons.filter(b=>norm(b.label)===norm(label)).length===1}

export const exploreRules=[
  test('vision.ocr','Распознавание меню','Tesseract распознаёт русские и английские строки. OpenCV выделяет возможные кнопки.',
    'Проверьте начальный кадр и загрузку языковых данных.',({views})=>{
      const error=views.find(v=>v.trace.ocrError)?.trace.ocrError;
      if(error)return {reason:error,state:'interrupted'};
      if(views.some(v=>!v.trace.menu.words.length))return {reason:'На одном из экранов текст не распознан'};
    }),
  test('vision.missing','На втором экране не найдена кнопка','Сравниваем подписи начального меню. Отсутствие совпадения требует проверки.',
    'Сверьте мобильное и широкое меню. Проверьте расположение элемента, перенос в другое меню и точность OCR.',({views})=>{
      if(views.length!==2||views.some(v=>v.trace.limitation||v.trace.ocrError))return {reason:'Два полных замера меню недоступны'};
      const [a,b]=views;
      const hits:Finding[]=[],tested:string[]=[];
      for(const [v,other] of [[a,b],[b,a]]){
        for(const c of v.trace.menu.buttons){
          if(!single(v.trace.menu.buttons,c.label))continue;
          const key=target(v.view,c.label);
          const found=other.trace.menu.buttons.some(o=>norm(o.label)===norm(c.label));
          if(found){tested.push(key);continue}
          if(!other.trace.menu.buttons.length&&c.source==='OCR')continue;
          hits.push({target:key,view:v.view,box:c.box,location:location(v.view,c.label),
            evidence:c.source+' · «'+c.label+'» найдена только здесь. Возможны другое меню или ошибка распознавания.'});
        }
      }
      return {hits,tested,reason:!hits.length&&!tested.length?'Нет сопоставимых кнопок':undefined};
    }),
  test('vision.contrast','Небольшой перепад яркости','Оцениваем отношение яркости 97-го и 3-го процентилей в области кнопки. Порог 2,0 экспериментальный.',
    'Проверьте читаемость надписи на реальном фоне. Измерение области не заменяет проверку цвета текста.',({views})=>{
      const hits:Finding[]=[],tested:string[]=[];
      for(const {view,trace} of views)for(const c of trace.menu.buttons){
        if(c.contrast==null||!single(trace.menu.buttons,c.label))continue;
        const key=target(view,c.label);
        tested.push(key);
        if(c.contrast<2)hits.push({view,target:key,location:location(view,c.label),box:c.box,
          evidence:'Перепад яркости в области «'+c.label+'» · '+c.contrast+' к 1'});
      }
      return {tested,hits,reason:!tested.length?'Нет областей для измерения яркости':undefined};
    }),
  test('scene.hit_area','Центр надписи не попадает в область нажатия','Проверяем получателя в центре интерактивной надписи через Phaser или PixiJS.',
    'Проверьте hitArea, масштаб и порядок интерактивных слоёв. Убедитесь, что нажатие получает нужный объект.',({views})=>{
      const hits:Finding[]=[],tested:string[]=[];
      for(const {view,trace} of views)for(const c of trace.menu.buttons){
        if(!['Phaser','PixiJS'].includes(c.source)||c.hit===undefined||!single(trace.menu.buttons,c.label))continue;
        const key=target(view,c.label);tested.push(key);
        if(!c.hit)hits.push({view,target:key,box:c.box,location:location(view,c.label),
          evidence:c.source+' · центр «'+c.label+'» не принадлежит верхнему интерактивному объекту с этой подписью.'});
      }
      if(!tested.length)return {reason:'Нет доступных интерактивных надписей Phaser или PixiJS',state:'skipped'};
      return {hits,tested};
    }),
  test('explore.response','Не подтверждена реакция на нажатие','Pixelmatch сравнивает два кадра до действия с кадром через 850 мс после него.',
    'Проверьте обработчик события, анимацию и длительность перехода. Отсутствие видимых изменений не доказывает поломку.',({views})=>{
      const hits:Finding[]=[],tested:string[]=[];
      for(const {view,trace} of views)for(const [i,s] of trace.steps.entries()){
        const key=target(view,s.label);
        if(s.reaction==='error')continue;
        tested.push(key);
        if(s.reaction==='uncertain')hits.push({view,target:key,location:location(view,s.label),frame:i,
          box:i?undefined:trace.menu.buttons.find(c=>c.label===s.label)?.box,
          evidence:'«'+s.label+'» · фон '+s.noise+'% изменившихся пикселей, после нажатия '+s.change+'%. В области кнопки до и после действия изменилось '+s.localNoise+'% и '+s.localChange+'% пикселей.'});
      }
      const missed=views.find(v=>!v.trace.steps.length);
      const error=views.some(v=>v.trace.steps.some(s=>s.reaction==='error'));
      return {hits,tested,reason:missed?.trace.reason||(error?'Во время действия зарегистрирована ошибка':
        !tested.length?'Реакцию не удалось оценить':undefined)};
    })
];
