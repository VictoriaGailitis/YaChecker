export const groups = ['zip','resources','js','sdk'] as const;
export type Group = typeof groups[number];
export type State = 'completed'|'skipped'|'timed_out'|'interrupted';
export type Profile = 'yandex-dev'|'fixture-adapter'|'local'|'trusted';
export type Job = {
  observationMs?:number;
  publicationFile?:{name:string;sha256:string};aiContext?:boolean;
  runId:string; projectId:string; previousRunId:string|null; profile:Profile; scope:'paths'|'behavior'|'menu'|'start'|'explore';
  fileName:string; sha256:string; queuedAt:number; startedAt:number;
};
export type Observation = {
  view?:View; bothViews?:boolean;
  type:'http'|'transport'|'blocked'|'exception'|'rejection'|'console'|'sdk'|'action';
  original?:string;atMs:number; url?:string; status?:number; message?:string; stack?:string; phase?:string;
  target?:string; location?:string; reason?:string; kind?:string;
};
export type Issue = {
  bothViews?:boolean;
  route?:import('./paths.ts').Route;ruleVersion?:number;frame?:number;
  group:Group|'publication'|'context'|'paths'|'behavior'|'security'|'code'|'layout'|'graphics'|'explore'; review?:boolean; file?:string; view?:View; box?:Box; checkId:string; fingerprint:string; title:string; location:string;
  description:string; evidence:string; fix:string; verify:string; rule?:string;
  related?:Group[]; atMs?:number; stack?:string; count?:number; target?:string; cause?:string;
};
export type Change = {
  change:'first'|'new'|'persistent'|'returned'|'unknown'|'resolved'|'limit';
  issue:Issue; reason?:string; sourceRunId?:string;
};
export type Check = {
  group:Group; status:'passed'|'problem'|'inconclusive'; executionState:State;
  reason?:string; evidence:string; checkId:string; description:string; location:string; fix:string;
};
export type RuleRun={checkId:string;tested:string[];reason?:string;state?:State;file?:string};
export type RuleResult=Omit<Check,'group'>&{group:Issue['group'];version:number;source:string;review:boolean;findings:number};
export type Archive = {
  fullyRead?:boolean;
  runs?:RuleRun[];
  paths:string[]; bytes:number; entries:number; hasIndex:boolean; issues:Issue[];
  executionState:State; reason?:string; blocked?:boolean;
};
export type Scan = {
  status:'skipped'|'clean'|'detected'|'error'; reason:string; version?:string;
  files?:number; infected?:number; signatures?:number; exitCode?:number; durationMs?:number;
  file?:string; signature?:string;
};
export type Box={x:number;y:number;width:number;height:number};
export type View='desktop'|'mobile';
export const screens={desktop:{width:960,height:660},mobile:{width:375,height:720}};
export type Layout={exploration?:import('./explore.ts').Exploration;runs?:RuleRun[];view:View;width:number;height:number;issues:Issue[];targets:string[];reason?:string;anchor?:string;screenshot?:boolean;
  graphics?:{runs:RuleRun[];surfaces:import('./graphics-probe.ts').Surface[];reason?:string;firstDeviation?:(number|null)[]}};
export type Analysis={callGraph?:import('./call-graph.ts').GraphSummary;runs?:RuleRun[];files:string[];issues:Issue[];limitations:string[]};
export type ExtraCheck=Omit<Check,'group'>&{group:'publication'|'context'|'paths'|'behavior'|'code'|'layout'|'graphics'|'explore';rules:Omit<Check,'group'>[]};
export type Runtime = {
  mobileSDKReady?:boolean;
  maps?:import('./paths.ts').Paths[];pathsRequested?:boolean;
  sdkMode?:string;behaviorRequested?:boolean;study?:import('./deep.ts').Diagnostics;layouts?:Layout[];exploreRuns?:RuleRun[];exploreRequested?:boolean;
  executionState:State; reason?:string; events:Observation[]; browser?:string; windowMs?:number;
  screenshot?:boolean; truncated?:boolean; reached?:boolean; anchor?:string; sdkTag?:boolean;
};
export type Data = {publication?:import('./publication.ts').Publication;context?:import('./context.ts').Context;analysis?:Analysis;archive:Archive; scan:Scan; runtime:Runtime};
export type Report = Job & Data & {
  ruleResults?:RuleResult[];
  schemaVersion:1; extraChecks?:ExtraCheck[]; reviews?:number; active:number; durationMs:number; queueMs:number; checks:Check[]; changes:Change[];
};
export function blank(reason:string):Data {
  return {
    archive:{paths:[],bytes:0,entries:0,hasIndex:false,issues:[],executionState:'skipped',reason},
    scan:{status:'skipped',reason},
    runtime:{events:[],executionState:'skipped',reason}
  };
}
export function brief(error:unknown) {
  return (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0,350);
}
export const limits = {
  bytes:100_000_000, upload:105_000_000, entries:2500, extractMs:12000, scanMs:40000, workerMs:85000,
  maxEvents:600, maxRuns:8, observeMs:5000
};
export function observationWindow(ms?:number){
  if(ms===3000||ms===5000||ms===10000)return ms;
  return process.env.GAMECHECK_TEST_OBSERVE_MS==='1700'?1700:limits.observeMs;
}
