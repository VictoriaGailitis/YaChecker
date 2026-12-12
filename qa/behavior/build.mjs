export async function behaviorBuilds(source,pack){
  const script=(html,name)=>html.replace('</head>','<script type="module" src="'+name+'"></script></head>');
  for(const broken of [true,false]){
    const files={...source};
    files['index.html']=script(source['index.html'],'boot.js');
    if(broken){
      files['index.html']=files['index.html'].replace('lang="ru"','lang="en"');
      files['game.js']=files['game.js'].replace('document.hidden && !paused','false && !paused');
      files['style.css']+='\n@media (orientation:landscape) and (max-height:400px){#start{position:fixed!important;left:110vw!important;transform:none!important}}';
    }
    files['progress.js']=broken?
      'export function restore(){localStorage.setItem("level.progress", "0")}':
      'export function restore(){if(!localStorage.getItem("level.progress"))localStorage.setItem("level.progress", "0")}';
    files['boot.js']=`import {restore} from './progress.js';
restore();
let audio;
const api=await YaGames.init();
const player=await api.getPlayer();
const gameplay=api.features.GameplayAPI;
document.querySelector('#start').addEventListener('click',async()=>{
  localStorage.setItem('level.progress','3');
  audio=new AudioContext();
  const oscillator=audio.createOscillator(),gain=audio.createGain();
  gain.gain.value=0.001;
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start();
  const db=indexedDB.open('medoedy',1);
  db.onupgradeneeded=()=>db.result.createObjectStore('game');
  db.onsuccess=()=>{db.result.transaction('game','readwrite').objectStore('game').put(3,'level');db.result.close()};
  gameplay.start();
  await player.setData({stage:3},true);
  api.adv.showFullscreenAdv({callbacks:{
    onOpen(){${broken?'':'gameplay.stop()'}},
    onClose(){${broken?'':'gameplay.start()'}}
  }});
});
${broken?'':"document.addEventListener('visibilitychange',()=>{if(document.hidden){gameplay.stop();audio?.suspend()}})"}
`;
    await pack(broken?'behavior-broken':'behavior-fixed',files);
    if(!broken){
      const reset=files['boot.js'].replace('const gameplay=',`await player.setData({stage:0},true);
const initial=indexedDB.open('medoedy',1);
initial.onupgradeneeded=()=>initial.result.createObjectStore('game');
initial.onsuccess=()=>{initial.result.transaction('game','readwrite').objectStore('game').put(0,'level');initial.result.close()};
const gameplay=`);
      await pack('behavior-reset',{...files,'boot.js':reset});
    }
    const code={...source,'index.html':script(source['index.html'],'extra.js')};
    code['extra.js']=broken?`/* Retire-example v0.0.1 */
function display(el){el.innerHTML=location.hash}
function paint(canvas){const gl=canvas.getContext('webgl');gl.clear(0)}
fetch('https://assets.invalid/info').catch(()=>{});`:
    `/* Retire-example v0.0.2 */
function display(el){el.textContent=location.hash}
function paint(canvas){const gl=canvas.getContext('webgl');if(gl)gl.clear(0)}`;
    await pack(broken?'behavior-code':'behavior-clean',code);
  }
  await pack('behavior-login',{...source,'index.html':script(source['index.html'],'login.js'),
    'login.js':"document.querySelector('#start').textContent='Войти через Google';fetch('https://accounts.invalid/login').catch(()=>{})"});
  await pack('behavior-map',{...source,'index.html':script(source['index.html'],'bundle.js'),
    'bundle.js':"throw Error('Test source map');\n//# sourceMappingURL=bundle.js.map",
    'bundle.js.map':JSON.stringify({version:3,file:'bundle.js',sources:['src/level.ts'],names:[],mappings:'AAKA'})});
  await pack('behavior-sdk',{...source,'index.html':script(source['index.html'],'dev.js'),
    'dev.js':`const sdk=await YaGames.init();
const player=await sdk.getPlayer();
document.querySelector('#start').addEventListener('click',()=>player.setData({stage:7},true));`});
}
