'use strict';
// Shared gameplay and drawing commands. The two ZIPs provide different renderers.
const field=document.getElementById('field');
const width=field.width=innerWidth,height=field.height=innerHeight;
const scale=Math.min(width/540,height/810),center=width/2,mid=height/2;
let score=0,record=0,lives=3,active=-1,last=-1,paused=false,screen='menu';
let timer,deadline,remaining,paint;
const key='medoedy.best.v1';
try{record=Number(localStorage.getItem(key))||0}catch{}
function schedule(delay){
  deadline=performance.now()+delay;
  timer=setTimeout(()=>active<0?show():hide(false),delay);
}
function show(){
  active=Math.floor(Math.random()*(last<0?9:8));
  if(last>=0&&active>=last)active++;
  schedule(Math.max(480,1450-score*24));
  draw();
}
function hide(caught){
  clearTimeout(timer);
  last=active;active=-1;
  if(caught){
    score++;
    if(score>record){
      record=score;
      try{localStorage.setItem(key,String(record))}catch{}
    }
  }else if(!--lives)screen='end';
  if(lives)schedule(caught?170:340);
  draw();
}
function play(){
  if(!paint||screen==='play')return;
  score=0;lives=3;last=-1;screen='play';paused=false;show();
}
function pause(){
  if(screen!=='play')return;
  paused=!paused;
  if(paused){clearTimeout(timer);remaining=Math.max(0,deadline-performance.now())}
  else schedule(remaining);
  draw();
}
function hit(i){
  if(screen==='play'&&!paused&&active===i&&i>=0)hide(performance.now()<deadline);
}
function draw(){
  const {image,text,oval,pill}=paint;
  paint.start();
  image('meadow',0,0,width/scale,height/scale);
  if(screen!=='play'){
    text('МЕДОЕДЫ!',0,-294,80,'#ffdc39',10);
    oval(0,23,320,84,0x689831);
    oval(0,12,304,80,0x562c31);
    image('hero',0,-84,303,271);
    text(screen==='menu'?'Успей поймать! У тебя три жизни.':'Игра окончена · '+score,0,102,25,'#452139',3);
    pill(0,207,316,90);
    text(screen==='menu'?'Играть':'Ещё раз',0,205,45,'#fffbea',4);
    text('★  Рекорд   '+record,0,313,33,'#4a2932',3);
  }else{
    text('Счёт  '+score,-130,-330,38,'#462842',4);
    text('♥'.repeat(lives),133,-330,42,'#e73a4e',4);
    text('★  Рекорд   '+record,0,-252,27,'#43233c',3);
    for(let i=0;i<9;i++){
      const x=(i%3-1)*165,y=(Math.floor(i/3)-1)*155+38;
      oval(x,y,146,63,0x739530);oval(x,y-6,141,60,0x974a2f);oval(x,y-10,126,49,0x492531);
      if(active===i&&!paused)image('hero',x,y-54,130,116);
      else text(String(i+1),x,y-12,21,'#ffd9b1',0);
    }
    pill(0,303,274,73);
    text(paused?'Продолжить':'Пауза',0,301,31,'#fffbea',3);
  }
  paint.end();
}
function ready(renderer){
  paint=renderer;
  draw();
  if(window.YaGames)YaGames.init().then(s=>s.features.LoadingAPI.ready());
}
field.addEventListener('pointerdown',e=>{
  const r=field.getBoundingClientRect();
  const x=((e.clientX-r.left)*width/r.width-center)/scale;
  const y=((e.clientY-r.top)*height/r.height-mid)/scale;
  if(screen!=='play'){if(Math.abs(x)<158&&Math.abs(y-207)<45)play();return}
  if(Math.abs(x)<137&&Math.abs(y-303)<37){pause();return}
  if(active>=0&&Math.abs(x-(active%3-1)*165)<75&&Math.abs(y-(Math.floor(active/3)-1)*155)<76)hit(active);
});
addEventListener('keydown',e=>{
  if(e.repeat)return;
  if(e.key==='Escape')pause();
  if(e.key==='Enter')play();
  if(/^[1-9]$/.test(e.key))hit(Number(e.key)-1);
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!paused)pause()});
