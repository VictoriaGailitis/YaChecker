import {defineRule,type Rule} from './engine.ts';
function path(id:string,title:string,method:string,evaluate:Rule<'paths'>['evaluate']){
  return defineRule<'paths'>({id,source:'paths',group:'paths',version:1,review:true,title,method,
    fix:'Сверьте доступность кнопок, подписи и переходы между экранами.',
    verify:'Загрузите новую версию с тем же профилем и сценарием «Карта путей».',evaluate});
}
export const pathRules=[
  path('path.discovery','Обход меню','Строим ограниченный граф видимых элементов и переходов на двух размерах экрана.',({maps})=>{
    const fail=maps.find(g=>g.limited);
    if(fail||maps.length!==2)return {state:'interrupted',reason:fail?.limited||'Неполный обход'};
    if(maps.some(g=>!g.edges.length))return {reason:'Не найдено однозначных переходов на одном из экранов'};
    if(maps.some(g=>g.stops.length||g.edges.some(e=>e.incomplete||!e.confirmed)))return {reason:'Часть действий пропущена или не подтверждена. См. карту путей.'};
  }),
  path('path.replay','Повтор прошлых путей','Воспроизводим действия по назначению кнопок и сопоставляем экраны.',({maps})=>{
    const prior=maps.flatMap(g=>g.replays);
    if(!prior.length)return {state:'skipped',reason:'Нет прошлых маршрутов с ошибками'};
    if(prior.some(r=>r.state!=='reached'))return {reason:'Часть путей не удалось подтвердить'};
  }),
  path('path.visual','Сравнение снимков','Сравниваем кадры по одному маршруту между версиями. Анимация тоже изменяет пиксели.',({maps})=>{
    if(!maps.some(g=>g.edges.some(e=>e.compare)))return {state:'skipped',reason:'Нет сопоставимых кадров'};
  })
];
