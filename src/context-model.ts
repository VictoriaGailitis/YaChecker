import {createHash} from 'node:crypto';
import {createReadStream,existsSync} from 'node:fs';
import {execFile,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {homedir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';

export type Answer={choice?:'risk'|'safe'|'unclear';probabilities?:Record<string,number>;tokens?:number;ms?:number;error?:string};
const cache=resolve(process.env.GAMECHECK_MODEL_DIR||(process.platform==='win32'?'D:/GameCheck-Cache/t-decision-03bbed48':'.cache/t-decision'));
const server=join(cache,'bin/llama-server.exe'),model=join(cache,'T-Decision-1-0.8B-Q4_K_M.gguf');
const interpreter=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
export function available(){return [server,model,join(cache,'packages/transformers'),join(cache,'src/tdecision_adapter.py')].every(p=>existsSync(p))}
async function verify(path:string,expected:string){
  const hash=createHash('sha256');
  for await(const bytes of createReadStream(path))hash.update(bytes);
  if(hash.digest('hex')!==expected)throw Error('Другая версия T-Decision или llama.cpp. Проверьте SHA-256.');
}
export async function decide(items:{api:string;code:string;risk:string;safe:string}[]):Promise<Answer[]>{
  if(!available())throw Error('Локальная модель не установлена. См. настройку T-Decision.');
  await verify(server,'550055b196f4f0f6129f4c5b8fd8afef42aaae3ee37dd4da536266085bc4e8a4');
  await verify(model,'728c15b52446c314fa93dd1af28d94ad6aefd163499afaf0749be8d7111f0e49');
  await verify(join(cache,'src/tdecision_adapter.py'),'012114fc738decb68edfb3ec072d3a7691c74ec41108c75e5306982dfa65328e');
  const reservation=createServer();
  reservation.listen(0,'127.0.0.1');
  await once(reservation,'listening');
  const port=String((reservation.address() as {port:number}).port);
  await new Promise<void>(done=>reservation.close(()=>done()));
  const child=spawn(server,['--model',model,'--alias','T-Decision-1','--host','127.0.0.1','--port',port,
    '--ctx-size','1024','--batch-size','1024','--ubatch-size','1024','--parallel','1','--threads','4',
    '--threads-batch','4','--no-cache-prompt','--no-context-shift','--n-gpu-layers','0','--flash-attn','on'],
    {cwd:cache,stdio:'ignore',windowsHide:true,timeout:51_000});
  let failed=false;
  child.on('error',()=>{failed=true});
  const close=()=>{child.kill()};
  process.once('exit',close);
  try{
    const end=Date.now()+12000;
    while(true){
      if(failed||child.exitCode!==null||Date.now()>end)throw Error('Не удалось запустить локальный llama-server');
      const ok=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(500),redirect:'error'})
        .then(async r=>{await r.body?.cancel();return r.ok}).catch(()=>false);
      if(ok)break;
      await wait(200);
    }
    const helper=fileURLToPath(new URL('../experiments/js-context/infer.py',import.meta.url));
    const python=process.env.PYTHON||(existsSync(interpreter)?interpreter:'python');
    const output=await new Promise<string>((done,reject)=>{
      const client=execFile(python,['-I','-X','utf8','-B',helper,cache,port],
        {cwd:cache,env:{...process.env,NO_PROXY:'127.0.0.1',HF_HOME:join(cache,'hf'),HF_HUB_OFFLINE:'1'},
          windowsHide:true,timeout:37_000,encoding:'utf8',maxBuffer:128000},
        (err,out)=>err?reject(Error(err.killed?'Таймаут адаптера T-Decision':'Не удалось выполнить локальный адаптер T-Decision. Проверьте Python и кеш.')):done(out));
      client.stdin?.on('error',()=>{}).end(JSON.stringify(items));
    });
    const rows=JSON.parse(output);
    if(!Array.isArray(rows)||rows.length!==items.length||!rows.every(r=>r.error||(['risk','safe','unclear'].includes(r.choice)
      &&r.tokens>0&&r.tokens<1024&&Number.isFinite(r.probabilities?.[r.choice]))))throw Error('Неожиданный ответ адаптера');
    return rows;
  }finally{close();process.removeListener('exit',close)}
}
