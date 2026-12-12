// The database owns the jobs. Only the order of project turns lives in memory.
// A waiting project keeps its turn even if new projects keep arriving.
export class ProjectTurns {
  private waiting:string[]=[];
  private previous?:string;
  pick<T extends {project:string}>(jobs:readonly T[]):T|undefined {
    const projects=new Set(jobs.map(j=>j.project));
    this.waiting=this.waiting.filter(p=>projects.has(p));
    for(const p of projects){
      if(p!==this.previous&&!this.waiting.includes(p))this.waiting.push(p);
    }
    if(this.previous!==undefined&&projects.has(this.previous))this.waiting.push(this.previous);
    this.previous=this.waiting.shift();
    return jobs.find(j=>j.project===this.previous);
  }
}
