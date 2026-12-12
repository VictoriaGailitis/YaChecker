const {readReport,prompt}=require('./core.cjs');
const [file,root,flag]=process.argv.slice(2);
if(!file||!root||flag&&flag!=='--prompt')throw Error('node editor/cli.cjs report.json game-directory [--prompt]');
const r=readReport(file,root);
for(const c of r.cards.filter(c=>c.active)){
  if(flag){console.log(prompt(c)+'\n');continue}
  const p=c.pos;
  const where=p?p.relative+':'+p.line+':'+p.column:'[без строки]';
  console.log(where+' '+(c.review?'warning':'error')+' '+c.fields.id+' '+c.fields.title);
}
