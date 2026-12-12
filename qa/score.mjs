// Offline acceptance checker. Only the QA side has access to the expected results.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
const spec=JSON.parse(await readFile(new URL('expected.json',import.meta.url),'utf8'));
const [folder,mode='all']=process.argv.slice(2);
if(!folder||!['all','history','single'].includes(mode))throw new Error('node qa/score.mjs <reports-folder> [all|history|single]');
const keys=Object.keys(spec.tests).filter(k=>mode==='all'||(mode==='history')===Boolean(spec.changes[k]));
const out={runs:0,TP:0,FP:0,FN:0,inconclusive:0,skipped:0,timed_out:0,interrupted:0,durationMs:0,errors:[]};
const changes=['first','new','persistent','returned','resolved','unknown','limit'];
function keyOf(issue){
  const {checkId:id,location, evidence}=issue;
  const data=JSON.stringify([location,evidence]);
  if(id==='archive.root_index')return 'root';
  if(id==='archive.name'&&data.includes('bonus art.txt'))return 'space';
  if(id==='archive.name'&&data.includes('бонус/hint.txt'))return 'cyrillic';
  if(id==='resource.http'&&data.includes('404')){
    if(data.includes('/assets/hero.svg'))return 'case';
    if(data.includes('/assets/Hero.svg'))return 'missing';
  }
  if(id==='js.uncaught'&&data.includes('Score data missing'))return 'score';
  if(id==='js.unhandled_rejection'&&data.includes('Hints unavailable'))return 'hints';
  if(id==='sdk.init_order'&&data.includes('YaGames is not defined'))return 'order';
  return '?'+id;
}
for(const name of keys){
  const [pattern,expected]=spec.tests[name];
  const error=msg=>out.errors.push(name+' '+msg);
  let report;
  try{ report=JSON.parse(await readFile(join(folder,name+'.json'),'utf8')) }
  catch(e){ error(e.code??e.message);continue }
  if(report.demo||report.fixtureSample||report.profile!==spec.profile||report.scope!=='menu'||
    !Array.isArray(report.checks)||!Array.isArray(report.changes)||!Number.isFinite(report.durationMs)||report.durationMs<0){
    error('wrong report format or profile');continue;
  }
  out.runs++;
  out.durationMs+=report.durationMs;
  const actual=spec.groups.map(g=>{
    const records=report.checks.filter(c=>c.group===g);
    if(records.length!==1){error('expected one check for '+g);return '?'}
    const c=records[0];
    if(!['completed','skipped','timed_out','interrupted'].includes(c.executionState))error('invalid executionState '+g);
    if(c.executionState!=='completed'&&!c.reason)error('missing reason '+g);
    if(c.status==='inconclusive')out.inconclusive++;
    if(['skipped','timed_out','interrupted'].includes(c.executionState))out[c.executionState]++;
    if(expected.includes('root')&&g!=='zip'&&c.executionState!=='skipped')error('must skip '+g);
    return ({passed:'P',problem:'F',inconclusive:'U'})[c.status]??'?';
  }).join('');
  if(actual!==pattern)error('groups '+actual+' expected '+pattern);
  const pending=new Set(expected), delta=[];
  for(const {change,issue,reason} of report.changes){
    if(!changes.includes(change)||!issue?.checkId){error('invalid change');continue}
    if(!issue.evidence||!issue.fix||!issue.title||!issue.verify)error('incomplete card '+issue.checkId);
    if(change==='limit')continue;
    const key=keyOf(issue);
    delta.push(key+'='+change);
    if(['unknown','resolved'].includes(change)){
      if(!reason)error('missing comparison evidence '+key);
      continue;
    }
    if(pending.delete(key))out.TP++;
    else {out.FP++;error('unexpected or duplicate '+key)}
  }
  if(pending.size){out.FN+=pending.size;error('missing '+[...pending].join(', '))}
  if(spec.changes[name]){
    const target=Object.entries(spec.changes[name]).map(([k,v])=>k+'='+v);
    if(!isDeepStrictEqual(delta.sort(),target.sort()))error('history '+delta.join(', '));
  }
}
out.complete=out.runs===keys.length;
console.log(JSON.stringify(out,null,2));
if(!out.complete||out.errors.length)process.exitCode=1;
