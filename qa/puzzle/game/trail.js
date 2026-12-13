'use strict';
const byId=id=>document.getElementById(id);
const tiles=byId('tiles');
let values=[],path=[],score=0,solved=false;
const sum=()=>path.reduce((n,i)=>n+values[i],0);
const adjacent=(a,b)=>Math.abs(a%4-b%4)+Math.abs(Math.floor(a/4)-Math.floor(b/4))===1;
function draw(hint){
  for(let i=0;i<16;i++){
    const button=tiles.children[i];
    button.textContent=values[i];
    button.setAttribute('aria-pressed',String(path.includes(i)));
    button.classList.toggle('last',path.at(-1)===i);
    button.disabled=solved;
  }
  byId('score').textContent=score;
  byId('formula').textContent=path.length?path.map(i=>values[i]).join(' + '):'С чего начнём?';
  byId('total').textContent=sum();
  byId('hint').textContent=hint||'';
  byId('undo').disabled=!path.length||solved;
  byId('next').textContent=solved?'Дальше':'Новое поле';
}
function choose(i){
  if(solved)return;
  if(path.includes(i))return draw('Это число уже выбрано.');
  if(path.length&&!adjacent(path.at(-1),i))return draw('Выберите соседнюю клетку.');
  if(sum()+values[i]>15)return draw('Больше 15. Попробуйте другое число.');
  path.push(i);
  if(sum()===15){
    solved=true;
    score++;
    draw('Тропа пройдена! Переходим к следующей?');
  }else draw();
}
function reset(){
  values=Array.from({length:16},()=>1+Math.floor(Math.random()*9));
  // Every board admits a solution, even when all random tiles are identical.
  const row=Math.floor(Math.random()*4),start=row*4+Math.floor(Math.random()*2);
  const first=1+Math.floor(Math.random()*6);
  values.splice(start,3,first,6,9-first);
  path=[];
  solved=false;
  draw();
}
for(let i=0;i<16;i++){
  const b=document.createElement('button');
  b.type='button';
  b.onclick=()=>choose(i);
  tiles.append(b);
}
byId('undo').onclick=()=>{path.pop();draw()};
byId('next').onclick=reset;
reset();
if(window.YaGames)YaGames.init().then(sdk=>sdk.features.LoadingAPI.ready());
