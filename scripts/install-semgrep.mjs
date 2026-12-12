import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
const win=process.platform==='win32',dir=fileURLToPath(new URL('../.cache/semgrep/',import.meta.url));
const version='1.189.0';
const exe=join(dir,'semgrep','bin',win?'semgrep-core.exe':'semgrep-core');
if(!existsSync(exe)){
  const python=process.env.PYTHON||(win?'py':'python3');
  const args=['-m','pip','install','--only-binary=:all:','--no-deps','--target',dir,'semgrep=='+version];
  const result=spawnSync(python,args,{stdio:'inherit',windowsHide:true});
  if(result.status!==0)throw Error('Для установки Semgrep укажите путь к Python с pip в переменной PYTHON.');
}
const info=spawnSync(exe,['-version'],{encoding:'utf8',windowsHide:true,timeout:10000});
if(info.status!==0||!(info.stdout+info.stderr).includes(version))throw Error('Не удалось проверить Semgrep Core '+version);
console.log('Semgrep Core',version);
