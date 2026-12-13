import {spawnSync} from 'node:child_process';
for(const args of [['tests/publication.mjs'],['tests/publication.mjs','offline'],['tests/publication.mjs','av'],['experiments/js-context/score.mjs']]){
  const run=spawnSync(process.execPath,args,{stdio:'inherit'});
  if(run.status!==0)throw Error('Failed '+args.join(' '));
}
