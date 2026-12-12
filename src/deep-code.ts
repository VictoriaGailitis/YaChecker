import {ancestor} from 'acorn-walk';
import type {Program} from 'acorn';
import {posix,join,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {TraceMap,originalPositionFor} from '@jridgewell/trace-mapping';
import {local} from '../scripts/prepare-deep.mjs';
import {brief,type Observation} from './model.ts';
import type {CodeStudy,Hint} from './deep.ts';

const run=promisify(execFile);
const simple=(n:any)=>n?.type==='Literal'?n.value:undefined;
function pathOf(n:any,depth=0):string{
  if(depth>6)return '';
  if(n?.type==='Identifier')return n.name;
  if(n?.type!=='MemberExpression')return '';
  return pathOf(n.object,depth+1)+'.'+(n.computed?simple(n.property):n.property.name);
}
const localPath=(file:string,url:string)=>posix.normalize(posix.join(posix.dirname(file),url));
export function graph(study:CodeStudy){
  const calls:{file:string;owner:string;callee:string}[]=[];
  const imports=new Map<string,string>(),links=new Map<string,string>();
  const id=(file:string,name:string)=>file+'#'+name;
  function collect(file:string,tree:Program,line:number,col:number){
    const literals=new Map<string,string>();
    for(const n of tree.body){
      if(n.type==='ImportDeclaration'&&String(n.source.value).startsWith('.')){
        for(const spec of n.specifiers)if(spec.type==='ImportSpecifier'){
          const name=spec.imported.type==='Identifier'?spec.imported.name:String(spec.imported.value);
          imports.set(id(file,spec.local.name),id(localPath(file,String(n.source.value)),name));
        }
      }
      if(n.type==='VariableDeclaration'&&n.kind==='const')for(const v of n.declarations){
        if(v.id.type==='Identifier'&&typeof simple(v.init)==='string')literals.set(v.id.name,simple(v.init));
      }
    }
    ancestor(tree,{CallExpression(node,_state,parents){
      if(study.hints.length>=180||calls.length>=3000){study.limited='Достигнут лимит графа вызовов';return}
      const idx=parents.findLastIndex(p=>['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(p.type));
      const owner=idx<0?'main':(parents[idx] as any).id?.name||(parents[idx-1] as any)?.id?.name||'callback@'+parents[idx].start;
      const api=pathOf(node.callee).replace(/^(?:window|globalThis|self)\./,'');
      if(node.callee.type==='Identifier')calls.push({file,owner,callee:api});
      const a=node.arguments[0],b=node.arguments[1],v=simple(a)??(a?.type==='Identifier'?literals.get(a.name):undefined);
      function hint(kind:Hint['kind'],key:string){
        const p=node.loc!.start;
        study.hints.push({kind,key:key.slice(0,160),file,line:line+p.line-1,col:p.column+(p.line===1?col:1),owner});
      }
      if(api==='localStorage.setItem'&&typeof v==='string'&&[0,'0','',false,null,'{}','[]'].includes(simple(b))&&
          !parents.slice(idx+1).some(p=>['IfStatement','ConditionalExpression','LogicalExpression','SwitchCase'].includes(p.type)))hint('reset',v);
      if(api.endsWith('.getContext')&&['webgl','webgl2','experimental-webgl'].includes(v)){
        const decl=parents.at(-2) as any,stmt=parents.at(-3) as any,block=parents.at(-4) as any;
        if(decl?.type==='VariableDeclarator'&&decl.id.type==='Identifier'&&Array.isArray(block?.body)){
          const next=block.body[block.body.indexOf(stmt)+1];
          const use=next?.type==='ExpressionStatement'?next.expression:null;
          if(use?.type==='CallExpression'&&use.callee.object?.name===decl.id.name&&!use.optional&&!use.callee.optional)
            hint('context',v+' → '+pathOf(use.callee));
        }
      }
      if(typeof v==='string'&&['fetch','open','location.assign','location.replace','document.location.replace'].includes(api)){
        try{
          const u=new URL(v,'https://game.invalid/');
          if(['https:','http:'].includes(u.protocol)&&u.hostname!=='game.invalid'&&(api==='fetch'||/auth|login|signin|oauth/i.test(u.pathname)))
            hint(/auth|login|signin|oauth/i.test(u.pathname)?'login':'network',u.origin+u.pathname);
        }catch{}
      }
    }});
  }
  function finish(){
    for(const c of calls){
      const target=imports.get(id(c.file,c.callee))||id(c.file,c.callee);
      const from=id(c.file,c.owner);
      if(!links.has(target)||c.owner==='main')links.set(target,from);
    }
    for(const h of study.hints){
      const steps=[id(h.file,h.owner)];
      while(steps.length<6){
        const from=links.get(steps[0]);
        if(!from||steps.includes(from))break;
        steps.unshift(from);
      }
      if(steps.length>1)h.chain=steps.join(' → ').slice(0,450);
    }
  }
  return {collect,finish};
}
const scripts=(files:string[])=>files.filter(f=>/\.[cm]?js$/i.test(f));
export async function scanCode(study:CodeStudy,root:string,files:string[],paths:string[]){
  const js=scripts(files),{retire,semgrep}=study;
  try{
    const lib=await import('retire');
    const repo=JSON.parse(lib.replaceVersion((await local('jsrepository.json')).toString()));
    const hash={sha1:(s:string)=>createHash('sha1').update(s).digest('hex')};
    const start=Date.now();
    for(const file of js){
      if(Date.now()-start>3200||retire.matches.length>=80){retire.reason='Лимит проверки зависимостей';break}
      const source=await readFile(join(root,file),'utf8');
      const seen=new Set<string>();
      for(const m of [...lib.scanFileContent(source,repo,hash),...lib.scanFileName(file,repo,true)]){
        if(!m.vulnerabilities?.length||seen.has(m.component))continue;
        seen.add(m.component);
        const refs=m.vulnerabilities.flatMap(v=>v.identifiers.CVE||[]).filter(c=>/^CVE-\d{4}-\d+$/.test(c)).slice(0,4);
        retire.matches.push({file,line:1,col:1,id:m.component,label:(m.component==='retire-example'?'Тестовая сигнатура Retire.js · ':'')+m.component+' '+m.version+' · '+m.vulnerabilities.length+
          ' совпадений по версии · '+(m.detection||'сигнатура')+(refs.length?' · '+refs.join(', '):'')});
      }
      retire.scanned.push(file);
    }
  }catch(e){retire.reason='Retire.js · '+brief(e)}
  let count=0;
  for(const file of js){
    if(count++>=100)break;
    const tail=(await readFile(join(root,file),'utf8')).slice(-600);
    const name=tail.match(/\/\/[#@]\s*sourceMappingURL=([^\s]+)/)?.[1];
    if(name&&!/[:\\?#]/.test(name)&&!name.startsWith('/')){
      const map=localPath(file,name);
      if(paths.includes(map)&&map.endsWith('.map'))study.maps.push({file,map});
    }
  }
  if(!js.length)return;
  try{
    const exe=process.env.SEMGREP_CORE||fileURLToPath(new URL('../.cache/semgrep/semgrep/bin/semgrep-core'+(process.platform==='win32'?'.exe':''),import.meta.url));
    const config=fileURLToPath(new URL('../scripts/gamecheck.yml',import.meta.url));
    const args=['-json_nodots','-rules',config,'-lang','js','-j','1','-timeout','1','-max_memory','320'];
    const deadline=Date.now()+7500;
    for(const file of js){
      if(semgrep.scanned.length>=60||Date.now()>=deadline){semgrep.reason='Достигнут лимит Semgrep';break}
      const {stdout}=await run(exe,[...args,resolve(root,file)],{windowsHide:true,timeout:Math.max(1,deadline-Date.now()),maxBuffer:2_000_000,cwd:resolve(root,'..')});
      const report=JSON.parse(stdout);
      if(report.errors.length||report.skipped_rules?.length){semgrep.reason='Не удалось полностью разобрать '+file;continue}
      if(semgrep.matches.length+report.results.length>80){semgrep.reason='Лимит результатов Semgrep';break}
      for(const m of report.results){
        if(relative(root,m.path).split(sep).join('/')!==file)throw Error('Не удалось сопоставить файл');
        semgrep.matches.push({file,line:m.start.line,col:m.start.col,id:m.check_id,label:m.check_id.endsWith('html-input')?
          'Внешнее значение передано в HTML без видимой обработки':'postMessage с неограниченным адресатом'});
      }
      semgrep.scanned.push(file);
    }
  }catch(e){semgrep.reason='Semgrep Core недоступен или прерван · '+String((e as NodeJS.ErrnoException).code||'таймаут или сбой')}
}

export async function mapFrames(root:string,study:CodeStudy,events:Observation[]){
  let remaining=3_000_000;
  for(const {file,map} of study.maps){
    const targets=events.filter(e=>['exception','rejection'].includes(e.type)&&e.stack?.includes('/'+file+':'));
    if(!targets.length)continue;
    try{
      const path=join(root,map),size=(await stat(path)).size;
      if(size>Math.min(remaining,1_000_000))continue;
      remaining-=size;
      const data=JSON.parse(await readFile(path,'utf8'));
      if(data.version!==3||typeof data.mappings!=='string'||!Array.isArray(data.sources))continue;
      const trace=new TraceMap(data);
      for(const e of targets){
        const match=e.stack!.split('/'+file+':')[1]?.match(/^(\d+):(\d+)/);
        if(!match||e.original)continue;
        const loc=originalPositionFor(trace,{line:Number(match[1]),column:Number(match[2])-1});
        if(loc.source&&loc.line)e.original=loc.source.slice(0,240)+':'+loc.line+':'+(loc.column+1);
      }
    }catch{/* A malformed map cannot replace the observed location. */}
  }
}
