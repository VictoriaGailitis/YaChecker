import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brief,limits,type Scan } from './model.ts';

const run=promisify(execFile);
const portable=fileURLToPath(new URL('../.cache/clamav/clamscan.exe',import.meta.url));
function scanner(){
  return process.env.CLAMSCAN_PATH || (process.platform==='win32' && existsSync(portable)?portable:'clamscan');
}

export async function scannerVersion(){
  const info=await run(scanner(),['--version'],{windowsHide:true,timeout:3500,maxBuffer:4096,encoding:'utf8'});
  return info.stdout.trim().slice(0,180);
}

export function scanResult(code:number,output:string,version:string,root='',expected?:number):Scan{
  const count=(field:string)=>{
    const match=output.match(new RegExp('^'+field+':\\s*(\\d+)','mi'));
    return match?Number(match[1]):undefined;
  };
  const files=count('Scanned files'),infected=count('Infected files'),signatures=count('Known viruses');
  const meta={version,files,infected,signatures,exitCode:code};
  const found=output.split(/\r?\n/).find(line=>line.endsWith(' FOUND'));
  if(code===1 && found && !/Heuristics\.Limits\.Exceeded/i.test(found)){
    const location=found.slice(0,found.lastIndexOf(': '));
    const file=root && location.toLowerCase().startsWith(root.toLowerCase())?
      location.slice(root.length+1).replaceAll('\\','/'):'ZIP';
    const signature=found.slice(found.lastIndexOf(': ')+2,-6).trim().slice(0,240);
    return {...meta,status:'detected',file,signature,reason:'ClamAV остановил запуск. '+file+' — '+signature};
  }
  const warning=output.split(/\r?\n/).find(line=>/^(?:LibClamAV )?(ERROR|WARNING|Error|Warning):|Limits\.Exceeded/i.test(line));
  if(code!==0||warning||!version.includes('/')||!files||!signatures||infected!==0||count('Total errors')){
    const diagnostic=warning?.replaceAll(root||'\0','ZIP').slice(0,240);
    return {...meta,status:'error',reason:'ClamAV не завершил проверку. '+(diagnostic||'Проверьте базы и сводку сканера.')};
  }
  if(expected!==undefined&&files<expected){
    return {...meta,status:'error',reason:'ClamAV проверил только '+files+' из '+expected+' файлов. Запуск остановлен.'};
  }
  return {...meta,status:'clean',reason:'ClamAV не обнаружил угроз.'};
}

export async function scan(root:string,expected:number):Promise<Scan>{
  const start=performance.now();
  const opts={windowsHide:true,timeout:limits.scanMs,maxBuffer:512000,encoding:'utf8' as const};
  let version='';
  const finish=(result:Scan)=>({...result,durationMs:Math.round(performance.now()-start)});
  try{
    version=await scannerVersion();
    if(!version.includes('/'))return finish({status:'error',version,reason:'Версия базы ClamAV недоступна. Запустите FreshClam.'});
    const result=await run(scanner(),['--recursive','--infected','--alert-exceeds-max=yes','--max-filesize=100M','--max-scansize=150M',root],opts);
    return finish(scanResult(0,result.stdout+'\n'+result.stderr,version,root,expected));
  }catch(error){
    const e=error as {code?:string|number;stdout?:string;stderr?:string;killed?:boolean};
    if(typeof e.code==='number' && version)return finish(scanResult(e.code,(e.stdout||'')+'\n'+(e.stderr||''),version,root,expected));
    return finish({status:'error',version,reason:e.code==='ENOENT'?'ClamAV не найден. Установите clamscan и базы или задайте CLAMSCAN_PATH.':
      e.killed?'Истекло время проверки ClamAV. Запуск остановлен.':'Сканирование прервано. '+brief(error).replaceAll(root,'ZIP')});
  }
}
