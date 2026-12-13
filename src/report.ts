import type {Job,Issue,Change,Data,Report,Check,RuleRun} from './model.ts';
import {verifyRoute} from './paths.ts';
import {diagnose} from './results.ts';
import {success} from './browser-rules.ts';
export {diagnose};

function extraProof(i:Issue,data:Data){
  if(i.group==='behavior'){
    const study=data.runtime.study,run=study?.runs.find(r=>r.checkId===i.checkId);
    if(!study||!run||run.state||!i.target)return;
    if(i.checkId.startsWith('audit.')){
      if(run.reason)return;
      if(!i.file||!data.analysis?.files.includes(i.file))return;
      if(['audit.retire','audit.semgrep'].includes(i.checkId)&&!run.tested.includes(i.file))return;
      return 'Тот же файл проверен повторно. Признак исчез.';
    }
    if(!study.activity.error&&!data.runtime.truncated&&run.tested.includes(i.target))
      return 'На том же объекте проведён повторный замер. Признак исчез.';
    return;
  }
  if(i.group==='explore'){
    const l=data.runtime.layouts?.find(l=>l.view===i.view);
    if(!l?.exploration||l.reason||l.exploration.limitation||!i.target||!l.anchor||data.runtime.truncated)return;
    if(data.runtime.exploreRuns?.some(r=>r.checkId===i.checkId&&r.tested.includes(i.target!)))
      return 'Повторно проверена та же подпись на том же экране. Признак исчез.';
    return;
  }
  if(i.group==='code'){
    if(data.analysis?.runs?.some(r=>r.checkId===i.checkId&&(!r.file||r.file===i.file)))return;
    if(i.file&&data.analysis?.files.includes(i.file))
      return 'Файл '+i.file+' разобран полностью. Этот признак больше не найден.';
    return;
  }
  const l=data.runtime.layouts?.find(l=>l.view===i.view);
  if(!l||l.reason||!l.anchor||!i.target)return;
  if(i.group==='graphics'){
    if(l.graphics&&!l.graphics.reason&&l.graphics.runs.some(r=>r.checkId===i.checkId&&r.tested.includes(i.target!)))
      return 'На том же полотне и экране '+l.width+' × '+l.height+' признак больше не наблюдается.';
    return;
  }
  if(l.runs?.some(r=>r.checkId===i.checkId&&!r.reason&&r.tested.includes(i.target!)))
    return 'Повторный замер '+l.width+' × '+l.height+' · '+i.location.split(' · ')[0]+' · проблема не повторилась.';
}

export type Memory={issue:Issue;runId:string;anchor?:string;closed:boolean};
export function updateMemory(memory:Map<string,Memory>,report:Report){
  for(const {issue,change} of report.changes){
    if(change==='unknown'||change==='limit')continue;
    memory.set(issue.fingerprint,{issue,anchor:issue.view?report.runtime.layouts?.find(l=>l.view===issue.view)?.anchor:report.runtime.anchor,runId:report.runId,closed:change==='resolved'});
  }
}
function proof(old:Memory,data:Data,checks:Check[],publicationRuns:RuleRun[]){
  const {issue:i}=old;
  if(i.group==='publication'){
    if(!data.publication||!i.target)return;
    const run=publicationRuns.find(r=>r.checkId===i.checkId);
    return run&&!run.state&&run.tested.includes(i.target)?'Проверено повторно · '+i.target+' · условие выполнено.':undefined;
  }
  if(i.group==='context'){
    if(!data.context||data.context.reason||!i.file||!data.analysis?.files.includes(i.file))return;
    if(!data.context.rows.some(row=>row.target===i.target))return 'Повторный разбор файла больше не обнаружил этот вызов.';
    return;
  }
  if(i.group==='behavior'&&!i.checkId.startsWith('audit.')){
    const comparable=(anchor?:string)=>i.checkId==='behavior.signin'?anchor?.split('|desktop=')[0]:anchor;
    if(!old.anchor||comparable(old.anchor)!==comparable(data.runtime.anchor))return;
  }
  if(i.group==='behavior'||i.group==='code'||i.group==='layout'||i.group==='graphics'||i.group==='explore'){
    if(i.view&&old.anchor!==data.runtime.layouts?.find(l=>l.view===i.view)?.anchor)return;
    return extraProof(i,data);
  }
  if(i.group==='security'){
    if(data.scan.status==='clean')return 'ClamAV проверил новую сборку без срабатываний. '+data.scan.version;
    return;
  }
  const check=checks.find(c=>c.group===i.group)!;
  if(check.executionState!=='completed'||check.status==='inconclusive')return;
  if(i.group==='zip'){
    if(!data.archive.blocked)return 'ZIP полностью прочитан. '+check.evidence;
    return;
  }
  const r=data.runtime;
  if(!r.reached||!old.anchor||r.anchor!==old.anchor)return;
  if(i.group==='resources'){
    const event=r.events.find(e=>success(e)&&(e.target||e.url)===i.target);
    return event?'GET '+event.url+' → HTTP '+event.status+(event.target?' · '+event.target:''):undefined;
  }
  if(i.group==='sdk')return check.status==='passed'?check.evidence:undefined;
  return 'Достигнуто то же состояние ('+r.anchor+'). За '+r.windowMs+' мс эта ошибка не повторилась.';
}

export function makeReport(job:Job,data:Data,memory:Map<string,Memory>,hasHistory:boolean):Report {
  if(job.scope==='paths')data.runtime.pathsRequested=true;
  if(job.scope==='behavior'){
    data.runtime.behaviorRequested=true;
    data.runtime.exploreRequested=true;
  }
  if(job.scope==='explore')data.runtime.exploreRequested=true;
  if(job.publicationFile&&!data.publication)data.publication={durationMs:0,media:[],reason:data.runtime.reason||'Этап не выполнен'};
  if(job.aiContext&&!data.context)data.context={durationMs:0,model:'T-Decision',rows:[],reason:data.runtime.reason||'Этап не выполнен'};
  const {issues,checks,extras,ruleResults,publicationRuns}=diagnose(data);
  const versionChange=(prev:Issue,version:number|undefined)=>{
    const previous=prev.ruleVersion??1; // all reports before migration correspond to v1
    if(version===undefined)return 'Правило отсутствует в текущем реестре.';
    if(previous!==version)return 'Изменилась версия правила ('+previous+' → '+version+'). Сравнение с прежним условием недоступно.';
  };
  const changes:Change[]=issues.map(issue=>{
    const old=memory.get(issue.fingerprint);
    const changed=old&&versionChange(old.issue,issue.ruleVersion);
    if(changed)return {issue,change:'first',reason:changed,sourceRunId:old!.runId};
    return {issue,change:old?(old.closed?'returned':'persistent'):hasHistory?'new':'first',sourceRunId:old?.runId};
  });
  const current=new Set(issues.map(i=>i.fingerprint));
  for(const [key,old] of memory){
    if(old.closed||current.has(key))continue;
    const rule=ruleResults.find(c=>c.checkId===old.issue.checkId);
    const changed=versionChange(old.issue,rule?.version);
    // A partial group can still supply positive evidence for a different file or viewport.
    const scoped=rule&&['behavior','code','graphics','dom','explore','context','publication'].includes(rule.source);
    const failed=!scoped&&rule?.executionState!=='completed';
    const playback=old.issue.route?verifyRoute(old.issue,data.runtime):undefined;
    const evidence=changed||failed?undefined:playback?playback.proof:proof(old,data,checks,publicationRuns);
    const check=[...checks,...extras].find(c=>c.group===old.issue.group);
    changes.push({issue:old.issue,sourceRunId:old.runId,change:evidence?'resolved':'unknown',
      reason:evidence||changed||playback?.why||rule?.reason||check?.reason||(old.issue.group==='publication'?'Не получено повторное измерение того же поля или материала.':old.issue.group==='context'?'Изменение оценки ИИ не подтверждает исправление.':old.issue.group==='code'?'Не удалось полностью разобрать тот же файл.':old.issue.group==='layout'?'Не удалось повторно измерить тот же элемент на том же экране.':old.issue.group==='security'?data.scan.reason:'Нет сопоставимого экрана или успешного запроса того же элемента.')});
  }
  for(const c of checks.filter(c=>c.status==='inconclusive')){
    const sdk=c.group==='sdk', id=sdk?'sdk.ready':c.group+'.limited';
    changes.push({change:'limit',issue:{
      group:c.group,checkId:id,fingerprint:id,location:sdk?'/sdk.js':c.group,
      title:sdk?'Готовность SDK не подтверждена':'Проверка ограничена',
      description:c.reason||'Не удалось собрать достаточно данных.',evidence:c.evidence,
      fix:c.executionState==='skipped'?'Устраните причину пропуска и запустите проверку повторно.':
      sdk?'Проверьте путь /sdk.js, дождитесь init и вызовите LoadingAPI.ready() при готовности интерфейса. Для реального SDK используйте поддерживаемое окружение.':
        'Проверьте ограничения стенда и повторите проверку с доступными зависимостями.',
      verify:sdk?'Подтвердите загрузку, завершение init и вызов ready в журнале.':'Получите полный журнал этого этапа.'
    }});
  }
  return {...job,...data,schemaVersion:1,checks,ruleResults,extraChecks:extras,changes,active:issues.filter(i=>!i.review).length,reviews:issues.filter(i=>i.review).length,
    durationMs:Math.max(0,Date.now()-job.startedAt),queueMs:job.startedAt-job.queuedAt};
}
