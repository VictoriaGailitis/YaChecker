import type {Archive,Box,Observation,Scan,View} from './model.ts';
import type {Surface} from './graphics-probe.ts';

export type CodeFact={file:string;line:number;col:number;url?:URL}&(
  | {kind:'html';tag:string;name:string;value:string;rel?:string;firstLine?:number}
  | {kind:'js';name:string;api:string;assignment:boolean;argument?:string;hasArgument:boolean}
);
export type Control={target:string;box:Box;bounds:number[];receivers:(string|null)[]};
export type Measurement={width:number;height:number;dx:number;dy:number;controls:Control[];partial:boolean};
export type BrowserFacts={
  paths:string[];events:Observation[];phases:(string|undefined)[];sdkRequest?:Observation;
  sdkUnavailable:boolean;blocked:Observation[];
  exceptions:{event:Observation;early:boolean;unavailable:boolean}[];
};
export type Facts={
  publication:import('./publication.ts').Publication;
  context:import('./context.ts').Context;
  paths:{maps:import('./paths.ts').Paths[]};
  behavior:import('./deep.ts').Study;
  explore:{views:{view:View;trace:import('./explore.ts').Exploration}[]};
  archive:{archive:Archive;names:string[];failure?:'size'|'invalid'};
  scan:Scan;
  code:CodeFact;
  dom:{view:View;width:number;height:number;first:Measurement;last:Measurement};
  graphics:{view:View;before?:Surface;current:Surface};
  browser:BrowserFacts;
};
