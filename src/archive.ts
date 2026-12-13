import { createRequire } from 'node:module';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join, dirname, resolve, sep } from 'node:path';
import { crc32 } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { brief, limits, type Archive } from './model.ts';
import {engine} from './registry.ts';

const yauzl = createRequire(import.meta.url)('yauzl');

export function safePath(raw:string, root:string) {
  const name = raw.replace(/\/$/, '');
  const parts = name.split('/');
  if (name.length>512 || parts.length>32 || parts.some(p=>!p || p.length>200 ||
      /[. ]$|[<>:"\\|?*\x00-\x1f\uFFFD]/.test(p) ||
      /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(p))) {
    throw Error('Недопустимый путь в ZIP: '+raw);
  }
  const path=resolve(root,name);
  if(!path.startsWith(resolve(root)+sep)) throw Error('Выход за каталог распаковки');
  return path;
}

class SizeLimit extends Error {}

export async function unpack(file:string,root:string,materials=false):Promise<Archive> {
  const maxBytes=materials?130_000_000:limits.bytes;
  const a:Archive={paths:[],entries:0,hasIndex:false,bytes:0,issues:[],executionState:'completed'};
  const names:string[]=[];
  let failure:'size'|'invalid'|undefined;
  const signal = AbortSignal.timeout(limits.extractMs);
  const tree = new Map<string,string>();
  const explicit = new Set<string>();
  let zip;
  try {
    await mkdir(root);
    zip=await yauzl.openPromise(file,{strictFileNames:true,autoClose:false,validateEntrySizes:true});
    if(zip.entryCount>limits.entries) throw Error('Больше '+limits.entries+' записей в архиве');
    for await(const entry of zip.eachEntry()){
      signal.throwIfAborted();
      if(++a.entries>limits.entries) throw Error('Превышен лимит записей');
      const name:string=entry.fileName;
      const path=safePath(name,root);
      const directory=name.endsWith('/');
      const type=(entry.externalFileAttributes>>>16)&0xf000;
      if((type && type!==(directory?0x4000:0x8000)) || entry.isEncrypted() ||
          (entry.externalFileAttributes&0x400) || (directory && entry.uncompressedSize))
        throw Error('Ссылка, шифрование или нестандартный тип записи: '+name);
      const segments=name.replace(/\/$/,'').split('/');
      for(let i=1;i<=segments.length;i++){
        const part=segments.slice(0,i).join('/');
        const key=part.normalize('NFC').toUpperCase();
        const expected=part+(i<segments.length||directory?'/':'');
        if((tree.has(key)&&tree.get(key)!==expected)||(i===segments.length&&explicit.has(key)))
          throw Error('Дублирующийся путь или коллизия имён: '+name);
        tree.set(key,expected);
        if(i===segments.length) explicit.add(key);
      }
      names.push(name);
      if(directory) continue;
      if(a.bytes+entry.uncompressedSize>maxBytes) throw new SizeLimit('Лимит '+maxBytes/1_000_000+' МБ превышен по размерам записей ZIP: '+(a.bytes+entry.uncompressedSize)+' байт');
      await mkdir(dirname(path),{recursive:true});
      let crc=0, actual=0;
      const counter=new Transform({transform(chunk,_encoding,done){
        if(a.bytes+chunk.length>maxBytes) return done(new SizeLimit('Лимит '+maxBytes/1_000_000+' МБ превышен при распаковке'));
        actual+=chunk.length;
        a.bytes+=chunk.length;
        crc=crc32(chunk,crc);
        done(null,chunk);
      }});
      await pipeline(await zip.openReadStreamPromise(entry),counter,createWriteStream(path,{flags:'wx'}),{signal});
      if(crc!==entry.crc32||actual!==entry.uncompressedSize) throw Error('Не совпадает размер или CRC: '+name);
      a.paths.push(name);
    }
    a.fullyRead=true;
    a.hasIndex=a.paths.includes('index.html');
    if(!materials&&!a.hasIndex){
      a.blocked=true;
      a.reason='Нет index.html в корне ZIP';
    }
  }catch(e){
    a.blocked=true;
    a.reason=signal.aborted?'Истекло время распаковки':brief(e);
    if(signal.aborted || ['EACCES','ENOSPC','EPERM','EIO'].includes((e as NodeJS.ErrnoException).code||'')){
      a.executionState=signal.aborted?'timed_out':'interrupted';
    }else{
      failure=e instanceof SizeLimit?'size':'invalid';
    }
  }finally{zip?.close()}
  if(materials)return a;
  // The gate is final before any diagnostic rule runs.
  const result=engine.run('archive',{archive:a,names,failure});
  return {...a,...result};
}
