import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {graphicsBuilds} from './graphics/build.mjs';
import {pathBuilds} from './paths/build.mjs';
import {behaviorBuilds} from './behavior/build.mjs';
import {exploreBuilds} from './explore/build.mjs';
const JSZip = createRequire(import.meta.url)('jszip');
const base = dirname(fileURLToPath(import.meta.url));
const source = {};
for (const name of ['index.html','game.js','style.css','assets/Hero.svg','assets/meadow.svg'])
  source[name] = (await readFile(join(base,'game',name),'utf8')).replaceAll('\r\n','\n');
// Double-clickable offline copy, separate from the SDK fixtures.
const svgUrl = path => 'data:image/svg+xml;base64,' + Buffer.from(source[path]).toString('base64');
const standalone = source['index.html']
  .replace('<script src="/sdk.js"></script>', '')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + source['style.css'] + '</style>')
  .replace('assets/meadow.svg', svgUrl('assets/meadow.svg'))
  .replace('assets/Hero.svg', svgUrl('assets/Hero.svg'))
  .replace('<script defer src="game.js"></script>', '')
  .replace('</body>', () => '<script>' + source['game.js'] + '</script>\n</body>');
await writeFile(join(base, 'medoedy.html'), standalone);
const cases = {
  '01-good':[], '02-no-index':['root'], '03-missing':['missing'], '04-throw':['js'],
  '05-sdk-order':['order'], '06-promise':['promise'], '07-no-ready':['timeout'],
  '08-case':['casing'], '09-two-names':['names'], '10-duplicates':['repeat'],
  '11-handled':['handled'], '12-after-click':['click'],
  'v1':['casing','js'], 'v2':['shift','js','promise','timeout'], 'v3':['root'], 'v4':[], 'v5':['casing']
};
const changes = {
  root:f=>{f['dist/index.html']=f['index.html'];delete f['index.html']},
  missing:f=>{delete f['assets/Hero.svg']},
  casing:f=>{f['index.html']=f['index.html'].replace('assets/Hero.svg','assets/hero.svg')},
  names:f=>{f['bonus art.txt']='ok';f['бонус/hint.txt']='ok'},
  order:f=>{f['index.html']=f['index.html'].replace('<script src="/sdk.js">','<script>YaGames.init()</script>\n  <script src="/sdk.js">')},
  timeout:f=>{f['game.js']=f['game.js'].replace('sdk.features.LoadingAPI.ready();','// Still loading')},
  shift:f=>{f['game.js']='// new build\n'.repeat(5)+f['game.js']},
  js:f=>{f['game.js']+='\nfunction renderScore() { throw new Error("Score data missing"); }\nsetTimeout(renderScore, 25);\n'},
  promise:f=>{f['game.js']+='\nfunction loadHints() { return Promise.reject(new Error("Hints unavailable")); }\nloadHints();\n'},
  repeat:f=>{changes.js(f); f['game.js']+='setTimeout(renderScore, 60);\nsetTimeout(renderScore, 100);\n'},
  handled:f=>{f['game.js']+='\nPromise.reject(new Error("Fallback")).catch(() => console.error("Handled fallback"));\n'},
  click:f=>{f['game.js']+='\nstart.addEventListener("click", function openLevel() { throw new Error("Level unavailable"); });\n'}
};
const out=join(base,'builds');
await mkdir(out,{recursive:true});
const hashes={};
async function pack(name, files){
  const zip=new JSZip();
  for(const [path,content] of Object.entries(files)){
    zip.file(path,content,{createFolders:false,date:new Date('2024-01-01T00:00:00Z')});
  }
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  await writeFile(join(out,name+'.zip'),bytes);
  hashes[name]=createHash('sha256').update(bytes).digest('hex');
}
for(const [name,mutations] of Object.entries(cases)){
  const f={...source};
  for(const mutation of mutations)changes[mutation](f);
  await pack(name,f);
}
const variants={
  audit1:['duplicate','reset','cover'],audit2:['shift','reset','clip'],audit3:['benign'],audit4:['cover'],
  'audit-code':['sdk','external','link','auth','dynamic'],
  'audit-scroll':['scroll'],'audit-canvas':['canvas'],'audit-partial':['partial']
};
const auditChanges={
  duplicate:f=>{f['index.html']=f['index.html'].replace('</body>','  <span hidden id="best"></span>\n</body>')},
  reset:f=>{f['game.js']+='\nfunction resetProfile(){ localStorage.removeItem("record"); }\n'},
  cover:f=>{
    f['index.html']=f['index.html'].replace('<button id="start">','<div class="promo"><button id="start">')
      .replace('</button>','</button><div id="banner">Скоро обновление</div></div>');
    f['style.css']+='\n.promo{position:relative} #banner{display:none} @media(max-width:480px){#banner{display:grid;place-items:center;position:absolute;inset:-2px;background:#582954;color:#fff;border-radius:12px;z-index:10;font-size:4em}}';
  },
  clip:f=>{f['style.css']+='\n@media(max-width:480px){body{overflow:hidden} #start{transform:translateX(38vw)}}'},
  scroll:f=>{f['style.css']+='\n@media(min-width:700px){body{min-height:115vh}}'},
  benign:f=>{f['game.js']+='\n// localStorage.clear()\nconst hintText="eval(1)";\n';
    f['index.html']=f['index.html'].replace('</body>','<button hidden>Скрытая</button><button disabled style="position:fixed;left:-200px">Пауза</button></body>')},
  sdk:f=>{f['index.html']=f['index.html'].replace('src="/sdk.js"','src="https://sdk.games.s3.yandex.net/sdk.js"')},
  external:f=>{f['index.html']=f['index.html'].replace('</body>','<img hidden src="https://example.invalid/a.png"></body>')},
  link:f=>{f['index.html']=f['index.html'].replace('</body>','<script>function help(){window.open("https://example.invalid/help")}</script></body>')},
  auth:f=>{f['game.js']+='\nfunction login(){ VK.Auth.login(); }\n'},
  dynamic:f=>{f['game.js']+='\nfunction legacyHint(){ return eval("2+2"); }\n'},
  canvas:f=>{f['index.html']='<!doctype html><title>Canvas</title><meta name="viewport" content="width=device-width"><canvas></canvas><script src="/sdk.js"></script><script>YaGames.init().then(s=>s.features.LoadingAPI.ready())</script>'},
  partial:f=>{f['game.js']+='\nfunction notFinished('}
};
for(const [name,mutations] of Object.entries(variants)){
  const f={...source};
  for(const mutation of mutations)(auditChanges[mutation]||changes[mutation])(f);
  await pack(name,f);
}
await graphicsBuilds(source,pack);
await exploreBuilds(source,pack);
await behaviorBuilds(source,pack);
await pathBuilds(source,pack);
await writeFile(join(base,'hashes.json'),JSON.stringify(hashes,null,2)+'\n');
if(process.argv.includes('--boundaries')){
  const size=Object.values(source).reduce((total,s)=>total+Buffer.byteLength(s),0);
  const pad=Buffer.alloc(100_000_001-size);
  for(const n of [100_000_000,100_000_001])
    await pack('bytes-'+n,{...source,'padding.dat':pad.subarray(0,n-size)});
}
console.log('ZIP:',Object.keys(hashes).length);
