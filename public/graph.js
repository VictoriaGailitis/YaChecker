// Existing reports without action inventories keep the original route tree.
window.gamecheckGraph=function gamecheckGraph(trail,graph,active,select){
  const c=graph.coverage;
  if(!trail||!c)return;
  const node=(tag,cls,text)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  };
  const box=node('section','gcGraph');
  box.setAttribute('aria-label','Покрытие действий на найденных экранах');
  const header=node('div','gcGraphHead');
  header.append(node('strong','','Проверено действий · '+(c.actions.length-c.untried)+' из '+c.actions.length),
    node('small','','Глубина · '+c.depth+' из '+c.limit+' шагов'));
  box.append(header);
  const labels={confirmed:'Есть реакция',fault:'С ошибкой',uncertain:'Реакция неясна',untried:'Пропущено'};
  if(c.actions.length){
    const ribbon=node('div','gcGraphRibbon');
    ribbon.setAttribute('aria-hidden','true');
    const legend=node('div','gcGraphLegend');
    for(const [state,label] of Object.entries(labels)){
      const total=state==='fault'?c.faults:c[state];
      if(!total)continue;
      for(let i=0;i<total;i++)ribbon.append(node('span','gcGraph-'+state));
      legend.append(node('span','gcGraph-'+state,label+' · '+total));
    }
    box.append(ribbon,legend);
  }
  const note=['Учтены только распознанные действия на посещённых экранах. Повторные клики считаются один раз.'];
  if(c.ignored)note.push('Подписи вне списка действий · '+c.ignored+'.');
  if(c.unnamed)note.push('Без подписи · '+c.unnamed+'.');
  if(c.partial)note.push('Неполный снимок состояния · '+c.partial+'.');
  box.append(node('small','gcGraphNote',note.join(' ')));
  if(c.actions.length){
    const disclosure=node('details','gcGraphDetails');
    disclosure.append(node('summary','','Переходы и пропуски по экранам'));
    for(const n of graph.nodes){
      const outgoing=c.actions.filter(a=>a.from===n.id);
      if(!outgoing.length)continue;
      const row=node('div','gcGraphRow');
      const head=node('strong');
      head.append(node('span','nodeId',n.id+1),node('span','',n.title));
      const actions=node('div','gcGraphActions');
      for(const a of outgoing){
        const edge=a.path&&graph.edges.find(e=>e.keys.join('/')===a.path);
        const el=node(edge?'button':'span','gcGraphStep gcGraph-'+a.state);
        if(edge){
          el.type='button';
          el.setAttribute('aria-pressed',String(edge===active));
          el.addEventListener('click',()=>{
            select(a.path);
            const target=Array.from(trail.querySelectorAll('[data-path]')).find(b=>b.dataset.path===a.path);
            target?.focus({preventScroll:true});
            (trail.querySelector('.pathDetail')||target)?.scrollIntoView({block:'nearest'});
          });
        }
        el.append(node('span','',a.label+(edge?' → '+(edge.to+1):'')),
          node('small','',labels[a.state]+(a.reason?' · '+a.reason:'')));
        actions.append(el);
      }
      row.append(head,actions);
      disclosure.append(row);
    }
    box.append(disclosure);
  }
  trail.querySelector('.pathBoard')?.before(box);
};
