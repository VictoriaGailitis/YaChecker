import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream,existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cache=fileURLToPath(new URL('../.cache',import.meta.url));
const home=join(cache,'clamav');
const setup=join(cache,'av-setup');
const version='1.5.5';
const file='clamav-'+version+'.win.x64.zip';
const sha256='90169f5e551010bfbd0208b50d9b2fa8988ef396cccbd46b0cc8cae03e22a4a4';
const fresh=join(home,'freshclam.exe');
const scan=join(home,'clamscan.exe');
const run=(exe,args)=>execFileSync(exe,args,{stdio:'inherit',windowsHide:true});
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Локальный установщик рассчитан на Windows x64. Для системной установки используйте freshclam.');
if(process.argv.includes('--install')){
  await mkdir(setup,{recursive:true});
  const archive=join(setup,file);
  if(!existsSync(archive)){
    run('curl.exe',['-fLsS','--proto','=https','--proto-redir','=https','--connect-timeout','20','--max-time','420',
      '-o',archive,'https://github.com/Cisco-Talos/clamav/releases/download/clamav-'+version+'/'+file]);
  }
  const hash=createHash('sha256');
  for await(const part of createReadStream(archive))hash.update(part);
  if(hash.digest('hex')!==sha256)throw Error('Неверная контрольная сумма. Проверьте архив '+archive);
  await mkdir(home,{recursive:true});
  run('tar.exe',['-xf',archive,'--strip-components','1','--exclude','*.pdb','--exclude','*.lib','-C',home]);
  await mkdir(join(home,'database'),{recursive:true});
  const config=join(home,'freshclam.conf');
  if(!existsSync(config))await writeFile(config,'DatabaseMirror database.clamav.net\nMaxAttempts 1\nConnectTimeout 20\nReceiveTimeout 120\n',{flag:'wx'});
  console.log('ClamAV '+version+' · SHA-256 OK');
}
if(!existsSync(fresh))throw Error('Сначала выполните pnpm av:install');
if(!process.argv.includes('--skip-update'))run(fresh,['--stdout','--quiet']);
run(scan,['--version']);
