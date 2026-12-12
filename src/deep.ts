import type {Issue,RuleRun} from './model.ts';
export type Point={file:string;line:number;col:number};
export type Hint=Point&{kind:'reset'|'context'|'login'|'network';key:string;owner:string;chain?:string};
export type Match=Point&{id:string;label:string};
export type FileScan={scanned:string[];matches:Match[];reason?:string};
export type CodeStudy={hints:Hint[];limited?:string;semgrep:FileScan;retire:FileScan;maps:{file:string;map:string}[]};
export type Signal={audio:number;contexts:number;ticks:number;state:string;paused:boolean};
export type Saved={kind:'localStorage'|'IndexedDB'|'SDK';key:string;result:'same'|'missing'|'reset'|'different'|'unavailable'};
export type Activity={
  started:boolean;language?:string;html?:string;words?:string;login?:string;
  ads:string[];storage:Saved[];writes:number;reloaded?:boolean;error?:string;
  pause?:{before:Signal;hidden:Signal;resumed:Signal;mode:string};
  rotation?:{before:string[];after:string[];outside:string[];screenshot:boolean;partial:boolean};
};
export type Study={code:CodeStudy;activity:Activity;requests:string[]};
export type Diagnostics=Study&{issues:Issue[];runs:RuleRun[]};
export const position=(p:Point)=>p.file+':'+p.line+':'+p.col;
export const emptyStudy=():Study=>({code:{hints:[],semgrep:{scanned:[],matches:[]},retire:{scanned:[],matches:[]},maps:[]},
  activity:{started:false,ads:[],writes:0,storage:[]},requests:[]});
