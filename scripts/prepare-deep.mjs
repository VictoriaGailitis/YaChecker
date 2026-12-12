import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const dir=fileURLToPath(new URL('../.cache/',import.meta.url));
const files={
  'yandex-dev-adapter.js':['https://yastatic.net/s3/games-static/sdk-dev/yandex-dev-adapter.js','b0e5af365b02f7afed31efa0a03f9527fc0a1d4cbf0f19738a771581e76e4cc5'],
  'jsrepository.json':['https://raw.githubusercontent.com/RetireJS/retire.js/432538543ac16b1ab3c1d22f89a103d50624a130/repository/jsrepository.json','b005aca059f889c16841d596c1cd0e158f8ab8fde2461146010669e0e6c0945c']
};
export function verify(file,bytes){
  if(createHash('sha256').update(bytes).digest('hex')!==files[file][1])
    throw Error('Изменился SHA-256 файла '+file+'. Проверьте обновление перед сменой версии.');
  return bytes;
}
export async function local(file){return verify(file,await readFile(join(dir,file)))}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await mkdir(dir,{recursive:true});
  for(const [name,[url]] of Object.entries(files)){
    try{await local(name)}catch{
      const r=await fetch(url,{signal:AbortSignal.timeout(30000)});
      if(!r.ok)throw Error(name+' · HTTP '+r.status);
      await writeFile(join(dir,name),verify(name,Buffer.from(await r.arrayBuffer())));
    }
    console.log(name,'SHA-256 OK');
  }
}
