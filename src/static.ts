import { readFile,stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parse as html, type DefaultTreeAdapterMap } from 'parse5';
import { parse, type Node } from 'acorn';
import { simple } from 'acorn-walk';
import { brief,type Analysis,type RuleRun } from './model.ts';
import {engine} from './registry.ts';
import type {CodeFact} from './facts.ts';
import {CallGraph} from './call-graph.ts';

type Collector=import('./context.ts').ContextCollector;
type Graph=ReturnType<typeof import('./deep-code.ts').graph>;
function external(value?:string){
  if(!value||! /^(?:https?:)?\/\//i.test(value.trim()))return;
  try{return new URL(value,'https://local.invalid/')}catch{return}
}
function literal(n?:Node){
  if(n?.type==='Literal'&&'value' in n&&typeof n.value==='string')return n.value;
  if(n?.type==='TemplateLiteral'&&'quasis' in n&&Array.isArray(n.quasis)&&n.quasis.length===1)
    return n.quasis[0].value.cooked as string|undefined;
}
function member(n:Node,depth=0):string{
  if(depth>6)return '';
  if(n.type==='Identifier'&&'name' in n)return String(n.name);
  if(n.type!=='MemberExpression')return '';
  const m=n as import('acorn').MemberExpression;
  const key=m.computed?literal(m.property):member(m.property,depth+1);
  return key?member(m.object,depth+1)+'.'+key:'';
}

export function collectCode(file:string,source:string,emit:(fact:CodeFact)=>void,graph?:Graph,collector?:Collector,links?:CallGraph){
  const limitations:string[]=[];
  const warn=(reason:string)=>{if(limitations.length<5)limitations.push(file+' · '+reason)};
  function script(text:string,line=1,col=1,mode='auto'){
    const options={ecmaVersion:'latest' as const,locations:true,allowReturnOutsideFunction:mode==='handler'};
    try{
      let tree;
      try{tree=parse(text,{...options,sourceType:mode==='module'?'module':'script'})}
      catch(e){if(mode!=='auto')throw e;tree=parse(text,{...options,sourceType:'module'})}
      graph?.collect(file,tree,line,col);
      collector?.collect(file,tree,text,line,col);
      links?.collect(file,tree,line,col);
      function check(node:Node,name:string,arg?:Node){
        const p=node.loc!.start;
        const argument=literal(arg);
        emit({kind:'js',file,name,api:name.replace(/^(?:window|globalThis|self)\./,''),argument,
          assignment:node.type==='AssignmentExpression',hasArgument:!!arg,url:external(argument),
          line:line+p.line-1,col:p.column+(p.line===1?col:1)});
      }
      simple(tree,{
        CallExpression:n=>check(n,member(n.callee),n.arguments[0]),
        NewExpression:n=>check(n,member(n.callee),n.arguments[0]),
        AssignmentExpression:n=>{if(n.operator==='=')check(n,member(n.left),n.right)}
      });
    }catch(e){warn('Не удалось разобрать JS с позиции '+line+':'+col+' · '+brief(e))}
  }
  if(!/\.html?$/i.test(file))script(source,1,1,/\.mjs$/i.test(file)?'module':'auto');
  else{
    const stack:DefaultTreeAdapterMap['node'][]=[html(source,{sourceCodeLocationInfo:true})];
    const ids=new Map<string,number>();
    while(stack.length){
      const node=stack.pop()!;
      if('childNodes' in node)for(let i=node.childNodes.length-1;i>=0;i--)stack.push(node.childNodes[i]);
      if(!('attrs' in node))continue;
      const tag=node.tagName,loc=node.sourceCodeLocation;
      const attrs=Object.fromEntries(node.attrs.map(a=>[a.name,a.value]));
      for(const {name,value} of node.attrs){
        const at=loc?.attrs?.[name];
        if(!at)continue;
        const firstLine=name==='id'?ids.get(value):undefined;
        if(name==='id'&&value&&!firstLine)ids.set(value,at.startLine);
        emit({kind:'html',file,name,tag,value,firstLine,url:external(value),rel:attrs.rel,line:at.startLine,col:at.startCol});
        if(/^on[a-z]+$/.test(name)&&value){
          const raw=source.slice(at.startOffset,at.endOffset);
          const prefix=raw.match(/^[^=]+=\s*["']?/)?.[0]||'';
          const lines=prefix.split('\n');
          script(value,at.startLine+lines.length-1,lines.length===1?at.startCol+prefix.length:lines.at(-1)!.length+1,'handler');
        }
      }
      if(tag==='script'&&!('src' in attrs)&&loc?.startTag&&/^(?:module|(?:text|application)\/(?:java|ecma)script)?$/i.test(attrs.type||'')){
        const start=loc.startTag;
        script(source.slice(start.endOffset,loc.endTag?.startOffset),start.endLine,start.endCol,attrs.type==='module'?'module':'script');
      }
    }
  }
  return limitations;
}

function inspectFile(file:string,source:string,graph?:Graph,collector?:Collector,links?:CallGraph){
  const session=engine.begin('code');
  let limited=false;
  const limitations=collectCode(file,source,fact=>{
    if(session.count<100)session.feed(fact);
    else limited=true;
  },graph,collector,links);
  if(limited)limitations.push(file+' · Лимит 100 находок');
  return {...session.finish(),limitations};
}
export function inspect(file:string,source:string){
  const {issues,limitations}=inspectFile(file,source);
  return {issues,limitations};
}

export async function analyze(root:string,paths:string[],graph?:Graph,collector?:Collector):Promise<Analysis>{
  const result:Analysis={files:[],issues:[],limitations:[]};
  const links=new CallGraph();
  const failed:RuleRun[]=[];
  const start=performance.now();
  let total=0;
  const files=paths.filter(p=>/\.(html?|[cm]?js)$/i.test(p)).sort((a,b)=>Number(b==='index.html')-Number(a==='index.html'));
  for(const [index,file] of files.entries()){
    if(index>=250||performance.now()-start>3500||result.issues.length>=200){
      result.limitations.push('Достигнут лимит анализа. Осталось файлов · '+(files.length-index));break;
    }
    try{
      const path=join(root,file);
      const size=(await stat(path)).size;
      if(size>1_500_000||total+size>6_000_000){result.limitations.push(file+' · лимит объёма');continue}
      total+=size;
      const parsed=inspectFile(file,new TextDecoder('utf8',{fatal:true}).decode(await readFile(path)),graph,collector,links);
      result.issues.push(...parsed.issues);
      for(const run of parsed.runs)if(run.reason)failed.push({...run,file});
      result.limitations.push(...parsed.limitations);
      if(!parsed.limitations.length)result.files.push(file);
    }catch(e){result.limitations.push(file+' · '+brief(e))}
  }
  result.runs=failed;
  const callGraph=links.finish();
  if(result.limitations.length)callGraph.limited=true;
  return {...result,callGraph};
}
