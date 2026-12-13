import {groups,type Data,type Group,type Check,type ExtraCheck,type Issue,type RuleResult,type RuleRun,type State} from './model.ts';
import {engine,registry,summaries} from './registry.ts';
import {browserFacts} from './browser-rules.ts';
import type {Source} from './engine.ts';

type Coverage={runs:RuleRun[];state:State;reason?:string;location:string;evidence:string};
const reviewMessage='Требуется ручная проверка';
const unique=(parts:(string|undefined)[])=>[...new Set(parts.filter(Boolean))].join(' · ')||undefined;

export function diagnose(data:Data){
  const {archive:a,runtime:r,analysis,scan}=data;
  const layouts=r.layouts||[],graphics=layouts.flatMap(l=>l.graphics?[l.graphics]:[]);
  const probes=layouts.flatMap(l=>l.exploration?[l.exploration]:[]);
  const exploreReason=probes.find(t=>t.limitation)?.limitation||(probes.length!==2?'Нет двух полных замеров':undefined);
  const maps=r.maps||[],walks=maps.length?engine.run('paths',{maps}).runs:[];
  const facts=browserFacts(r.events,a.paths);
  for(const g of maps)for(const e of g.edges)facts.blocked.push(...e.events.filter(o=>o.type==='blocked'));
  const browser=engine.run('browser',facts);
  const publication=data.publication&&engine.run('publication',data.publication);
  const context=data.context&&engine.run('context',data.context);
  const av=engine.run('scan',scan);
  // Keep the original chronological order even when different rules consume the same event stream.
  const seen=new Map<string,Issue>();
  for(const issue of [...a.issues,...av.issues,...browser.issues.sort((x,y)=>(x.atMs||0)-(y.atMs||0)),
    ...maps.flatMap(g=>g.issues),...(r.study?.issues||[]),...(analysis?.issues||[]),...layouts.flatMap(l=>l.issues),...(publication?.issues||[]),...(context?.issues||[])]){
    const old=seen.get(issue.fingerprint);
    if(old)old.count=(old.count||1)+(issue.count||1);
    else seen.set(issue.fingerprint,{...issue});
  }
  const issues=[...seen.values()];
  for(const i of issues){
    if(i.group==='js'){
      const original=r.events.find(e=>e.original&&e.stack===i.stack)?.original;
      if(original)i.evidence+='\nПо source map сборки · '+original;
    }
  }
  const {sdkRequest,sdkUnavailable,phases,blocked}=facts;
  const counts=maps.reduce((n,g)=>n+g.edges.reduce((m,e)=>m+e.events.filter(x=>x.type==='http').length,0),0)+r.events.filter(e=>e.type==='http').length;
  const evidence:Record<Group,string>={
    zip:a.blocked?(a.reason||'Остановлено'):a.paths.length+' файлов · '+a.bytes.toLocaleString('ru-RU')+' байт · index.html в корне',
    resources:'Ответы HTTP · '+counts+' · Заблокировано стендом · '+blocked.length+
      blocked.slice(0,4).map(e=>'\n'+e.url+' — '+e.reason).join('')+(sdkUnavailable?'\nGET /sdk.js → HTTP '+sdkRequest?.status:''),
    js:'Уникальные ошибки · '+issues.filter(i=>i.group==='js'||i.related?.includes('js')).length+' · Окно '+(r.windowMs||0)+' мс'+(maps.length?' · после действия 850 мс':''),
    sdk:[r.sdkTag?'Ссылка /sdk.js':'Нет статической ссылки /sdk.js',sdkRequest?'HTTP '+sdkRequest.status:'Нет ответа /sdk.js',...phases].join(' → ')
  };

  const layoutLimits=layouts.flatMap(l=>l.reason?[l.view+' · '+l.reason]:[]);
  if(layouts.length===1)layoutLimits.push('Нет замера для второго экрана');
  const layoutReason=unique(layoutLimits);
  const graphicsReason=graphics.find(g=>g.reason)?.reason||layoutReason;
  const skip=r.executionState==='completed'?'skipped':r.executionState;
  const coverage:Record<Source,Coverage>={
    publication:{runs:publication?.runs||[],location:'metadata.json и медиа',
      state:!publication?'skipped':data.publication?.reason?'interrupted':'completed',
      reason:!publication?'Не приложен комплект публикации':data.publication?.reason,
      evidence:'Материалов · '+(data.publication?.media.length||0)},
    context:{runs:context?.runs||[],location:'Контекст JavaScript',state:!context?'skipped':data.context?.reason?'interrupted':'completed',
      reason:!context?'Эксперимент не выбран':data.context?.reason,
      evidence:'Фрагментов · '+(data.context?.rows.length||0)+' · выводы ИИ требуют проверки'},
    archive:{runs:a.runs||[],state:a.executionState,
      reason:a.fullyRead?undefined:a.reason,
      location:'ZIP',evidence:a.paths.length+' файлов · '+a.bytes+' байт'},
    scan:{runs:av.runs,state:'completed',location:scan.file||'ZIP',evidence:scan.reason},
    browser:{runs:browser.runs,state:r.executionState,reason:r.reason,location:'Chromium',evidence:''},
    code:{runs:analysis?.runs||[],location:'Файлы ZIP',state:!analysis?skip:analysis.limitations.length?'interrupted':'completed',
      reason:analysis?unique(analysis.limitations.slice(0,4)):r.reason||'Нет данных',
      evidence:'Разобрано файлов · '+(analysis?.files.length||0)},
    dom:{runs:layouts.flatMap(l=>l.runs||[]),location:'960 × 660 и 375 × 720',
      state:!layouts.length?skip:layoutReason?'interrupted':'completed',reason:layouts.length?layoutReason:r.reason||'Нет данных',
      evidence:layouts.map(l=>l.width+' × '+l.height+' · элементов '+l.targets.length).join(' / ')},
    paths:{runs:walks,location:'Переходы между экранами',state:maps.length?'completed':skip,
      reason:maps.length?undefined:r.pathsRequested?r.reason||'Обход не запущен':'Выберите сценарий «Карта путей»',
      evidence:'Экранов · '+maps.reduce((n,g)=>n+g.nodes.length,0)+' · переходов · '+maps.reduce((n,g)=>n+g.edges.length,0)},
    behavior:{runs:r.study?.runs||[],location:'Код и браузер',state:r.study?'completed':skip,
      reason:r.study?undefined:r.behaviorRequested?r.reason||'Нет наблюдений':'Выберите сценарий «Поведение и код»',
      evidence:r.study?'Сохранений · '+r.study.activity.writes+' · файлов Semgrep · '+r.study.code.semgrep.scanned.length+
        ' · Retire.js · '+r.study.code.retire.scanned.length:''},
    explore:{runs:r.exploreRuns||[],location:'Меню игры',
      state:!r.exploreRequested?'skipped':!probes.length?skip:exploreReason?'interrupted':'completed',
      reason:!r.exploreRequested?'Выберите сценарий «Исследовать игру»':r.reason||exploreReason,
      evidence:layouts.map(l=>l.view+' · кнопок '+(l.exploration?.menu.buttons.length||0)+' · нажатий '+(l.exploration?.steps.length||0)).join(' / ')},
    graphics:{runs:graphics.flatMap(g=>g.runs),location:'canvas',
      state:!graphics.length?'skipped':graphicsReason?'interrupted':'completed',reason:graphicsReason,
      evidence:layouts.map(l=>l.view+' · '+(l.graphics?.surfaces.map(s=>s.key+' '+s.kind+' '+s.size.join('×')).join(', ')||'нет полотна')).join(' / ')}
  };
  const ruleResults:RuleResult[]=Object.values(registry).map(meta=>{
    const {id:checkId,group,source,version,method:description,fix,review}=meta;
    const stage=coverage[source],runs=stage.runs.filter(t=>t.checkId===checkId);
    const found=issues.filter(i=>i.checkId===checkId);
    const missing=source==='graphics'&&!runs.length;
    const failed=runs.find(t=>t.state==='interrupted');
    const state=failed?.state||runs.find(t=>t.state)?.state;
    const executionState=missing?'skipped':state||(source==='graphics'?'completed':stage.state);
    const reason=missing?(r.reason||graphicsReason||'Нет подходящего графического контекста'):failed?.reason||stage.reason||
      unique(runs.map(t=>t.reason))||(review&&found.length?reviewMessage:undefined);
    const status=found.length&&!review?'problem':reason||executionState!=='completed'?'inconclusive':'passed';
    const summary=source==='browser'?evidence[group as Group]:stage.evidence;
    return {checkId,source,version,group,description,fix,review,findings:found.length,
      location:stage.location,executionState,status,reason,
      evidence:found.length?found.map(i=>i.location).join(', '):reason||summary};
  });
  const checks:Check[]=groups.map(group=>{
    const stage=group==='zip'?a:r;
    const problem=issues.some(i=>i.group===group||i.related?.includes(group));
    const children=ruleResults.filter(c=>c.group===group);
    const failure=children.find(c=>c.executionState==='interrupted');
    const incomplete=failure||(!problem&&children.find(c=>c.status==='inconclusive')||undefined);
    const executionState=stage.executionState==='completed'&&incomplete?incomplete.executionState:stage.executionState;
    const reason=stage.reason||incomplete?.reason;
    const [description,location,fix]=summaries[group];
    return {group,description,location,fix,checkId:group+'.summary',status:problem?'problem':(reason||executionState!=='completed')?'inconclusive':'passed',
      executionState,reason,evidence:executionState==='skipped'?reason||'Пропущено':evidence[group]};
  });
  const extras:ExtraCheck[]=[];
  const additional=[
    ['publication','publication','Карточка и промоматериалы'],['context','context','Контекст JavaScript'],['code','code','Статический анализ HTML и JS'],['layout','dom','Вёрстка в Chromium'],['graphics','graphics','Canvas и WebGL'],['explore','explore','Исследование игры'],['behavior','behavior','Поведение и код'],['paths','paths','Карта путей']
  ] as const;
  for(const [group,source,description] of additional){
    if(source==='publication'&&!publication||source==='context'&&!context)continue;
    if(source==='paths'&&!r.pathsRequested)continue;
    if(source==='behavior'&&!r.behaviorRequested)continue;
    if(source==='graphics'&&!graphics.length||source==='explore'&&!r.exploreRequested)continue;
    const stage=coverage[source];
    const rules=ruleResults.filter(c=>c.group===group&&(!['graphics','explore','behavior','paths','publication','context'].includes(source)||c.executionState!=='skipped'));
    const reason=unique([stage.reason,...rules.map(c=>c.reason),['behavior','context','publication'].includes(source)&&!rules.length?'Нет доступных наблюдений':undefined]);
    extras.push({group,description,location:stage.location,evidence:stage.evidence||reason||'',reason,
      executionState:rules.some(c=>c.executionState==='interrupted')?'interrupted':stage.state,rules,
      fix:'Устраните причину ограничения и повторите проверку.',checkId:group+'.summary',
      status:rules.some(c=>c.status==='problem')?'problem':reason?'inconclusive':'passed'});
  }
  return {issues,checks,extras,ruleResults,publicationRuns:publication?.runs||[]};
}
