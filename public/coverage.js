'use strict';
const el=id=>document.getElementById(id);
const data=JSON.parse(el('snapshot').textContent);
const {stats,rows,rules}=data;
const dict=new Map(rules.map(r=>[r.id,r]));
const names={full:'Полное',partial:'Частичное',lab:'Эксперимент',manual:'Вручную',tip:'Рекомендация',group:'Группа',obsolete:'Упразднено',process:'Процесс'};
const fmt=s=>s.split('-').reverse().join('.');
const add=(parent,tag,label='',cls='')=>{
  const e=document.createElement(tag);
  e.textContent=label;e.className=cls;parent.append(e);return e;
};
if(location.protocol!=='file:')el('home').href='/';
el('lead').textContent='Яндекс Игры · редакция от '+fmt(data.revision)+' · сверено '+fmt(data.checkedAt)+'. Здесь показаны возможности движка, результаты конкретной игры доступны в её отчёте.';
el('method').textContent='В статистике '+stats.active+' действующих строк без групп, рекомендаций и упразднённых пунктов. Во всех разделах '+stats.rows+' записей. Из '+stats.rules+' правил движка '+stats.mapped+' связаны с документами. Остальные проверки перечислены ниже.';
for(const r of rules.filter(r=>r.standalone)){
  const line=add(el('extra'),'p');
  add(line,'code',r.id);add(line,'span',' · '+r.method);
}
const section=el('section'),category=el('category'),search=el('search');
for(const [k,v] of Object.entries(names))category.add(new Option(v,k));
for(const key of ['','full','partial','lab','manual']){
  const btn=add(el('kpi'),'button','','metric '+key);
  btn.dataset.key=key;
  add(btn,'strong',stats[key||'active']);
  add(btn,'span',names[key]||'Требования');
  btn.onclick=()=>{section.value='active';category.value=key;search.value='';draw()};
}
const normalize=s=>s.toLowerCase().replaceAll('ё','е');
const lines=rows.map(row=>{
  const tr=add(el('rows'),'tr'),first=add(tr,'td');
  const link=add(first,'a',row.id+' ↗');
  link.href=row.source;link.target='_blank';link.rel='noopener noreferrer';link.title='Открыть документ Яндекс Игр';
  add(first,'strong',row.topic);
  add(add(tr,'td'),'span',names[row.category],'badge '+row.category);
  const cell=add(tr,'td');
  const list=row.rules.map(key=>dict.get(key));
  if(list.length){
    const details=add(cell,'details');
    add(details,'summary',list.length===1?list[0].id:'Правила · '+list.length);
    for(const r of list){
      const p=add(details,'p');
      add(p,'code',r.id+' · v'+r.version);
      if(r.review)add(p,'small',r.source==='context'?' · ИИ, проверить вручную':' · проверить вручную');
      add(p,'span',r.method);
    }
    if(list.length>1) add(cell,'small',list.slice(0,2).map(r=>r.id).join(', ')+(list.length>2?'…':''));
  }else cell.textContent=row.pilot||({group:'См. подпункты',process:'В консоли',obsolete:'—'}[row.category]||'Проверяет автор');
  add(tr,'td',row.note);
  const words=normalize([row.id,row.topic,row.note,row.pilot,...list.flatMap(r=>[r.id,r.method,r.title])].join(' '));
  return {row,tr,words};
});
function draw(){
  const q=normalize(search.value.trim()),scope=section.value,key=category.value;
  let count=0,total=0;
  for(const {row,tr,words} of lines){
    const inside=scope==='all'||(scope==='active'?row.kind==='requirement':scope===row.section);
    total+=Number(inside);
    const matches=/^\d+(\.\d+)*$/.test(q)?row.id===q||row.id.startsWith(q+'.'):words.includes(q);
    tr.hidden=!inside||!!key&&row.category!==key||!matches;
    if(!tr.hidden)count++;
  }
  el('match').textContent=count?'Показано '+count+' из '+total:'Совпадений нет. Измените поиск или выберите «Все разделы».';
  for(const b of el('kpi').children)b.setAttribute('aria-pressed',String(scope==='active'&&b.dataset.key===key&&!q));
}
for(const control of [search,section,category])control.oninput=()=>{
  if(control===category&&['tip','group','obsolete','process'].includes(category.value))section.value='all';
  if(control===section)category.value='';
  draw();
};
el('reset').onclick=()=>{section.value='active';category.value='';search.value='';draw()};
draw();
