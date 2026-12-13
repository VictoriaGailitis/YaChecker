import type {Facts} from './facts.ts';
import {brief,type Issue,type RuleRun,type State} from './model.ts';

export type Source=keyof Facts;
export type Metadata={
  id:string;version:number;source:Source;group:Issue['group'];title:string;
  method:string;fix:string;verify:string;rule?:string;review:boolean;
};
export type Finding=Pick<Issue,'location'|'evidence'>&Partial<Omit<Issue,'checkId'|'ruleVersion'|'rule'|'group'|'review'>>;
export type Evaluation={hits?:Finding[];tested?:string[];reason?:string;state?:State};
export type Rule<S extends Source>=Metadata&{
  source:S;applies?:(fact:Facts[S])=>boolean;
  evaluate:(fact:Facts[S])=>Evaluation|void;
};
type AnyRule={[S in Source]:Rule<S>}[Source];
const sources:Record<Source,Issue['group'][]>={
  publication:['publication'],context:['context'],paths:['paths'],behavior:['behavior'],explore:['explore'],archive:['zip'],scan:['security'],code:['code'],dom:['layout'],
  graphics:['graphics'],browser:['resources','js','sdk']
};

export function defineRule<S extends Source>(r:Rule<S>):Rule<S>{return r}

function card(meta:Metadata,h:Finding):Issue{
  if(typeof h.location!=='string'||typeof h.evidence!=='string')throw Error('Неполное доказательство');
  const {group,id,review,rule,title,method,fix,verify,version}=meta;
  return {title,description:method,fix,verify,...h,group,checkId:id,ruleVersion:version,review,rule,
    fingerprint:h.fingerprint??JSON.stringify([id,h.target??h.location])};
}

// A session consumes observations one at a time. It never retains the AST or raw frames.
export class Session<S extends Source>{
  private rules:Rule<S>[];
  private results=new Map<string,RuleRun>();
  private findings=new Map<string,Issue>();
  constructor(rules:Rule<S>[]){this.rules=rules}
  get count(){return this.findings.size}
  feed(fact:Facts[S]){
    for(const rule of this.rules){
      const run=this.results.get(rule.id)??{checkId:rule.id,tested:[] as string[]};
      if(run.state==='interrupted')continue;
      try{
        if(rule.applies&&!rule.applies(fact))continue;
        this.results.set(rule.id,run);
        const result=rule.evaluate(fact);
        if(!result)continue;
        const issues=result.hits?.map(h=>card(rule,h))??[];
        if(result.reason)run.reason=result.reason;
        if(result.state)run.state=result.state;
        if(result.tested)run.tested.push(...result.tested);
        for(const issue of issues){
          const previous=this.findings.get(issue.fingerprint);
          if(previous)previous.count=(previous.count||1)+(issue.count||1);
          else this.findings.set(issue.fingerprint,issue);
        }
      }catch(e){
        run.reason='Ошибка правила '+rule.id+' · '+brief(e);
        run.state='interrupted';
        run.tested=[];
        this.results.set(rule.id,run);
      }
    }
  }
  finish(){return {issues:[...this.findings.values()],runs:[...this.results.values()]}}
}

export function buildEngine(rules:readonly AnyRule[]){
  const registry:Record<string,Metadata>=Object.create(null);
  const bySource=new Map<Source,AnyRule[]>();
  for(const r of rules){
    if(!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(r.id)||registry[r.id])
      throw Error('Повтор или неверный ID правила '+r.id);
    if(!Object.hasOwn(sources,r.source)||!sources[r.source].includes(r.group))throw Error('Неизвестный источник или группа '+r.id);
    if(!Number.isSafeInteger(r.version)||r.version<1||typeof r.evaluate!=='function'||
      [r.title,r.method,r.fix,r.verify].some(t=>!t?.trim()))throw Error('Неполное правило '+r.id);
    const {id,source,group,version,rule,title,method,fix,verify,review}=r;
    registry[id]=Object.freeze({id,source,group,version,rule,title,method,fix,verify,review});
    const list=bySource.get(source)??[];
    list.push(Object.freeze({...r}));
    bySource.set(source,list);
  }
  function begin<S extends Source>(source:S){
    // The only insertion above uses the discriminant on the typed definition.
    return new Session<S>((bySource.get(source)??[]) as unknown as Rule<S>[]);
  }
  function run<S extends Source>(source:S,fact:Facts[S]){
    const session=begin(source);
    session.feed(fact);
    return session.finish();
  }
  return {registry:Object.freeze(registry),begin,run};
}
