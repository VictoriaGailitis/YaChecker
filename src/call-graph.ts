import {ancestor} from 'acorn-walk';
import type {Program,AnyNode,Node,Function as Fn} from 'acorn';
import {posix} from 'node:path';

export type Route={api:string;location:string;path:string;conditions:string[];linked:boolean;entry:boolean};
export type GraphSummary={functions:number;calls:number;linked:number;limited:boolean;routes:Route[]};
type Place={owner:string;name:string;location:string;conditions:string[];argument?:string};
type Edge=Place&{target:string;external:boolean};
type Sink=Place&{api:string};
const key=(file:string,name:string)=>JSON.stringify([file,name]);
const id=(n?:Node|null)=>n?.type==='Identifier'&&'name' in n?String(n.name):'';
const callable=(n?:Node|null):n is Fn=>!!n&&['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n.type);
const apiPattern=/^(?:(?:localStorage|sessionStorage)\.(?:setItem|removeItem|clear)|(?:document\.)?location(?:\.href|\.assign|\.replace)?|open|fetch|FB\.login|VK\.Auth\.login|google\.accounts\.id\.prompt|[\w$.]+\.(?:getContext|showFullscreenAdv|showRewardedVideo|play))$/;
function dotted(node:AnyNode,depth=0):string{
  if(depth>5)return '';
  if(node.type==='Identifier')return node.name.slice(0,100);
  if(node.type!=='MemberExpression'||node.computed)return '';
  const base=dotted(node.object,depth+1);
  return base?base+'.'+id(node.property):'';
}
function expression(n:AnyNode,depth=0):string{
  if(depth>=3)return '…';
  if(n.type==='UnaryExpression')return n.operator+expression(n.argument,depth+1);
  if(n.type==='BinaryExpression'||n.type==='LogicalExpression')
    return expression(n.left,depth+1)+' '+n.operator+' '+expression(n.right,depth+1);
  if(n.type==='CallExpression')return (dotted(n.callee)||'функция')+'(…)';
  if(n.type==='Literal')return typeof n.value==='boolean'||n.value===null?String(n.value):'…';
  return dotted(n)||'…';
}
function guards(stack:AnyNode[]){
  const result:string[]=[];
  for(let i=stack.length-2;i>=0&&result.length<3;i--){
    const n=stack[i],next=stack[i+1];
    if(callable(n))break;
    if(n.type==='IfStatement'||n.type==='ConditionalExpression'){
      if(n.test!==next)result.unshift((next===n.consequent?'если ':'иначе · ')+expression(n.test).slice(0,75));
    }else if(n.type==='LogicalExpression'&&next===n.right)
      result.unshift(expression(n.left).slice(0,75)+' '+n.operator+' …');
    else if(n.type==='SwitchCase')result.unshift(n.test?'ветка switch':'default');
    else if(n.type==='BlockStatement'&&n.body.length<150){
      const prev=n.body[n.body.indexOf(next as typeof n.body[number])-1];
      if(prev?.type==='IfStatement'&&!prev.alternate){
        const last=prev.consequent.type==='BlockStatement'?prev.consequent.body.at(-1):prev.consequent;
        if(last?.type==='ReturnStatement'||last?.type==='ThrowStatement')
          result.unshift('после выхода при '+expression(prev.test).slice(0,65));
      }
    }
  }
  return result;
}
function targetFile(file:string,value:unknown){
  if(typeof value!=='string'||!/^\.{1,2}\//.test(value)||/[?#:\\]/.test(value)||value.length>380)return;
  const path=posix.join(posix.dirname(file),value);
  if(!path.startsWith('../'))return path;
}

// The graph only holds names, positions and small condition descriptions. AST objects stay local to collect().
export class CallGraph{
  private definitions=new Set<string>();
  private ambiguous=new Set<string>();
  private exports=new Map<string,{target:string;external:boolean}>();
  private edges:Edge[]=[];
  private sinks:Sink[]=[];
  private limited=false;
  collect(file:string,tree:Program,line:number,col:number){
    if(this.limited)return;
    const imports=new Map<string,{file:string;name:string}>();
    const names=new Map<Fn,string>();
    const main=key(file,'');
    const point=(node:Node)=>{
      const p=node.loc!.start;
      return file+':'+(line+p.line-1)+':'+(p.column+(p.line===1?col:1));
    };
    const declare=(fn:Fn,name:string)=>{
      if(!name||name.length>100)return;
      const tag=key(file,name);
      if(this.definitions.has(tag))this.ambiguous.add(tag);
      this.definitions.add(tag);
      names.set(fn,name);
    };
    for(const s of tree.body){
      if(this.definitions.size+this.exports.size+imports.size>4500){this.limited=true;return}
      if(s.type==='ImportDeclaration'){
        const target=targetFile(file,s.source.value);
        if(target)for(const spec of s.specifiers){
          const name=spec.type==='ImportNamespaceSpecifier'?'*':spec.type==='ImportDefaultSpecifier'?'default':id(spec.imported);
          if(name)imports.set(spec.local.name,{file:target,name});
        }
      }
      if(s.type==='ExportNamedDeclaration'){
        const target=targetFile(file,s.source?.value);
        if(!s.source||target)for(const spec of s.specifiers){
          const name=id(spec.local),alias=id(spec.exported);
          if(name&&alias)this.exports.set(key(file,alias),{target:key(target||file,name),external:!!target});
        }
      }
      const exported=s.type==='ExportNamedDeclaration'||s.type==='ExportDefaultDeclaration';
      const decl=exported?s.declaration:s;
      const register=(fn:Fn,name:string)=>{
        declare(fn,name);
        if(exported)this.exports.set(key(file,s.type==='ExportDefaultDeclaration'?'default':name),
          {target:key(file,name),external:false});
      };
      if(callable(decl))register(decl,'id' in decl&&decl.id?decl.id.name:'default');
      if(decl?.type==='VariableDeclaration'&&decl.kind==='const')for(const v of decl.declarations)
        if(callable(v.init)&&v.id.type==='Identifier')register(v.init,v.id.name);
      if(s.type==='ExportDefaultDeclaration'&&decl?.type==='Identifier')
        this.exports.set(key(file,'default'),{target:key(file,decl.name),external:false});
    }
    const shadowed=new Set<string>();
    function local(node:Node|undefined|null,stack:AnyNode[]){
      const name=id(node);
      if(name&&stack.some(callable))shadowed.add(name);
    }
    // Conservatively skip a name when any nested binding could hide it in this script.
    ancestor(tree,{
      VariableDeclarator(n,_,stack){local(n.id,stack)},
      Function(n,_,stack){
        for(const p of n.params)local(p,stack);
        if('id' in n&&stack.slice(0,-1).some(callable))local(n.id,stack);
      }
    });
    const visit=(node:Extract<AnyNode,{type:'CallExpression'|'AssignmentExpression'}>,stack:AnyNode[])=>{
      if(this.edges.length>=3000||this.sinks.length>=80){this.limited=true;return}
      const call=node.type==='CallExpression',raw=dotted(call?node.callee:node.left);
      if(!raw||raw.length>130)return;
      const api=raw.replace(/^(?:window|globalThis|self)\./,'');
      const [base,member,...rest]=raw.split('.');
      const binding=imports.get(base);
      const direct=call&&!rest.length&&!shadowed.has(base)&&(!member||binding?.name==='*');
      const interesting=apiPattern.test(api);
      if(!direct&&!interesting)return;
      const owner=stack.findLast(callable) as Fn|undefined,label=owner?(names.get(owner)||'callback@'+owner.start):'';
      const place:Place={owner:owner?key(file,label):main,name:label||'модуль',location:point(node),conditions:guards(stack)};
      const arg=call?node.arguments[api.endsWith('.setItem')?1:0]:node.right;
      if(arg?.type==='Literal'&&[false,null,0,'0',''].includes(arg.value as string))
        place.argument='начальное значение';
      else if(owner&&arg?.type==='Identifier'&&id(owner.params[0])===arg.name)place.argument='параметр';
      if(interesting)this.sinks.push({...place,api});
      if(direct){
        const name=binding?.name==='*'?member:binding?.name||base;
        if(name)this.edges.push({...place,target:key(binding?.file||file,name),external:!!binding});
      }
    };
    ancestor(tree,{CallExpression:(n,_,stack)=>visit(n,stack),AssignmentExpression:(n,_,stack)=>visit(n,stack)});
  }
  finish():GraphSummary{
    const incoming=new Map<string,Edge[]>();
    let linked=0;
    for(const edge of this.edges){
      let ref:{target:string;external:boolean}|undefined=edge;
      for(let i=0;ref?.external&&i<6;i++)ref=this.exports.get(ref.target);
      if(!ref||ref.external||!this.definitions.has(ref.target)||this.ambiguous.has(ref.target))continue;
      linked++;
      const list=incoming.get(ref.target)||[];
      if(list.length<16)list.push(edge);else this.limited=true;
      incoming.set(ref.target,list);
    }
    const routes:Route[]=this.sinks.map(sink=>{
      const queue:Place[][]=[[sink]],seen=new Set<string>();
      let best=queue[0];
      for(let i=0;i<queue.length&&i<64;i++){
        const path=queue[i],first=path[0];
        if(seen.has(first.owner))continue;
        seen.add(first.owner);
        if(first.name==='модуль'){best=path;break}
        if(path.length>best.length)best=path;
        const more=incoming.get(first.owner)||[];
        if(path.length>=6||queue.length>=64){if(more.length)this.limited=true;continue}
        for(const caller of more)queue.push([caller,...path]);
      }
      const conditions=best.flatMap(x=>x.conditions).slice(0,8);
      if(sink.argument==='параметр'){
        for(let i=best.length-2;i>=0;i--){
          if(best[i].argument==='начальное значение')conditions.push('Первый параметр получает начальное значение');
          if(best[i].argument!=='параметр')break;
        }
      }
      return {api:sink.api,location:sink.location,conditions,linked:best.length>1,entry:best[0].name==='модуль',
        path:best.map(x=>x.name+' ('+x.location+')').join(' → ')+' → '+sink.api};
    });
    return {functions:this.definitions.size,calls:this.edges.length,linked,limited:this.limited,routes};
  }
}
