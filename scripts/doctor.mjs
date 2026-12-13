import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {local} from './prepare-deep.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const read=file=>JSON.parse(readFileSync(file,'utf8'));
function command(exe,args,expected){
  const out=execFileSync(exe,args,{windowsHide:true,timeout:12000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  if(!expected.test(out))throw Error('Unexpected version: '+out.slice(0,140));
  return out.split(/\r?\n/)[0].slice(0,130);
}
const py=(script,...args)=>command(process.env.PYTHON||'python',['-I','-B','-c',script,...args],/OK/);
const checks={
  async packages(){
    const pkg=read('package.json'),deps=Object.entries({...pkg.dependencies,...pkg.devDependencies});
    for(const [name,version] of deps){
      const actual=read(join('node_modules',name,'package.json')).version;
      if(actual!==version)throw Error(name+' '+actual+', expected '+version);
    }
    const {default:sharp}=await import('sharp');
    await sharp({create:{width:2,height:2,channels:3,background:'white'}}).png().toBuffer();
    const {registry}=await import('../src/registry.ts');
    return deps.length+' packages, Sharp, '+Object.keys(registry).length+' rules';
  },
  chromium(){
    const cfg=read('node_modules/playwright-core/browsers.json').browsers.find(b=>b.name==='chromium-headless-shell');
    const path=process.env.PLAYWRIGHT_BROWSERS_PATH;
    const dir=path==='0'?resolve('node_modules/playwright-core/.local-browsers'):resolve(path||'.cache/browsers');
    const exe=join(dir,'chromium_headless_shell-'+cfg.revision,'chrome-headless-shell-win64','chrome-headless-shell.exe');
    if(!existsSync(exe))throw Error('Missing Chromium shell '+cfg.revision);
    return command(exe,['--version'],new RegExp(cfg.browserVersion.replaceAll('.','\\.')));
  },
  fixtures(){
    const names=['qa/builds','qa/publication/builds'].map(d=>readdirSync(d).filter(f=>f.endsWith('.zip')).length);
    if(!names.every(n=>n>0))throw Error('Missing ZIP fixtures');
    return names.join(' + ')+' ZIP files';
  },
  media(){
    return ['ffprobe','ffmpeg'].map(name=>command(join('.cache/media',name+'.exe'),['-version'],/version 9\.1/).split(' ')[2]).join(' + ');
  },
  async sdk(){
    await local('yandex-dev-adapter.js');
    await local('jsrepository.json');
    return 'SDK dev adapter and Retire.js database, SHA-256 verified';
  },
  semgrep(){
    return command(process.env.SEMGREP_CORE||'.cache/semgrep/semgrep/bin/semgrep-core.exe',['-version'],/1\.189\.0/);
  },
  metrics(){
    return py("import sys;sys.path.insert(0,'.cache/metrics');import psutil;assert psutil.__version__=='7.2.2';print('psutil 7.2.2 OK')");
  },
  async clamav(){
    const {scannerVersion}=await import('../src/scan.ts');
    const v=await scannerVersion();
    if(!v.includes('/'))throw Error('No ClamAV signature database');
    return v;
  },
  async model(){
    const {available}=await import('../src/context-model.ts');
    const base=process.env.GAMECHECK_MODEL_DIR;
    if(!base||!available()||!existsSync(join(base,'tokenizer/tokenizer.json')))throw Error('Missing model, llama-server or tokenizer');
    return py("import sys;sys.path.insert(0,sys.argv[1]);import jinja2,tokenizers;print('T-Decision files and bindings OK')",join(base,'packages'));
  }
};
const args=process.argv.slice(2),quiet=args.includes('--quiet');
for(const key of args.filter(k=>k!=='--quiet')){
  try{
    if(!Object.hasOwn(checks,key))throw Error('Unknown component');
    const result=await checks[key]();
    if(!quiet)console.log('OK',key,result);
  }catch(e){
    if(!quiet)console.error('FAIL',key,e.message.slice(0,250));
    process.exitCode=1;
  }
}
