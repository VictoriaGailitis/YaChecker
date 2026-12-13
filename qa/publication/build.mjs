import '../../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../../src/browser.ts';
import {mediaTool} from '../../src/publication.ts';
import JSZip from 'jszip';
import sharp from 'sharp';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';

const out='qa/publication/builds';
await mkdir(out,{recursive:true});
const files={};
for(const name of ['index.html','game.js','style.css','assets/meadow.svg','assets/Hero.svg'])
  files[name]=await readFile('qa/game/'+name,'utf8');
async function pack(name,content){
  const z=new JSZip();
  for(const [file,body] of Object.entries(content))z.file(file,body,{date:new Date('2026-01-01T00:00:00Z'),createFolders:false});
  await writeFile(join(out,name+'.zip'),await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
}
const contextData={
  broken:{
    storage:'localStorage.setItem("level.progress","0");',
    webgl:'function draw(canvas){const gl=canvas.getContext("webgl");gl.clear(gl.COLOR_BUFFER_BIT)}',
    login:'function startGame(){FB.login(response=>{if(response.authResponse)play();else showError("Войдите для игры")})}',
    ads:'function showAd(sdk){game.resume();sdk.adv.showFullscreenAdv({callbacks:{onOpen(){game.resume()}}})}',
    audio:'function onVisibilityChange(music){if(document.hidden)music.play();}',
    redirect:'window.addEventListener("load",()=>{location.href="https://example.invalid/continue"})'
  },
  fixed:{
    storage:'if(localStorage.getItem("level.progress")===null)localStorage.setItem("level.progress","0");',
    webgl:'function draw(canvas){const gl=canvas.getContext("webgl");if(!gl)return draw2D(canvas);gl.clear(gl.COLOR_BUFFER_BIT)}',
    login:'function menu(){guestButton.onclick=()=>play();optionalLogin.onclick=()=>FB.login(play)}',
    ads:'function showAd(sdk){game.pause();sdk.adv.showFullscreenAdv({callbacks:{onClose(){game.resume()},onError(){game.resume()}}})}',
    audio:'function onVisibilityChange(music){if(document.hidden)music.pause();else music.play()}',
    redirect:'document.querySelector("#more").onclick=()=>{location.href="https://example.invalid/continue"}'
  },
  unclear:{
    storage:'function write(){localStorage.setItem("level.progress","0")}',
    webgl:'function renderer(canvas){return canvas.getContext("webgl")}',
    login:'function auth(cb){FB.login(cb)}',
    ads:'function ad(sdk,callbacks){sdk.adv.showFullscreenAdv({callbacks})}',
    audio:'function startTrack(music){music.play()}',
    redirect:'function go(next){location.href=next}'
  }
};
for(const name of ['broken','fixed','unclear','returned']){
  const modules={...contextData[name==='returned'?'broken':name]};
  const game={...files};
  game['index.html']=game['index.html'].replace('</head>','<script defer src="storage.js"></script></head>');
  // Only persistence is executed. Other files are code-reading samples, never imported.
  for(const [kind,code] of Object.entries(modules))
    game[kind+'.js']=(name==='returned'?'\n\n':'')+code+(kind==='storage'?'\ndocument.querySelector("#start").addEventListener("click",()=>localStorage.setItem("level.progress","3"));':'');
  await pack('context-'+name,game);
}
if(process.argv.includes('--context-only'))process.exit(0);
const manifest={
  languages:['ru'],rating:'6+',categories:['Аркады'],tags:['Реакция'],keywords:'медоеды, рекорд',
  platforms:['desktop','mobile'],orientation:'portrait',
  texts:{ru:{title:'Медоеды!',short:'Лови шустрых медоедов и установи новый рекорд.',
    seo:'Медоеды прячутся в норках. Проверьте свою реакцию, набирайте очки и улучшайте личный рекорд.',
    about:'На поляне девять норок, из которых по очереди выглядывают медоеды. Они становятся всё быстрее. Соберите как можно больше очков и попробуйте превзойти свой рекорд.',
    howTo:'Касайтесь медоеда, пока он не спрятался в норке. На компьютере можно использовать клавиши от 1 до 9. За каждый пропуск теряется жизнь. После трёх пропусков начните заново.'}},
  assets:{icon:'icon.png',cover:'cover.png',showcase:'showcase.jpg',desktop:['play.jpg','second.jpg'],mobile:['phone.jpg','phone2.jpg'],video:'game.mp4'}
};
await writeFile('qa/publication/metadata.json',JSON.stringify(manifest,null,2)+'\n');
await mkdir('.test-data',{recursive:true});
const tmp=await mkdtemp(resolve('.test-data/promo-'));
const browser=await chromium.launch(browserOptions());
const images={};
try{
  for(const mobile of [false,true]){
    const page=await browser.newPage({viewport:mobile?{width:720,height:1280}:{width:1280,height:720}});
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url()),n=u.pathname.slice(1)||'index.html';
      if(u.hostname!=='game.invalid'||!Object.hasOwn(files,n))return route.abort();
      await route.fulfill({body:files[n],contentType:n.endsWith('svg')?'image/svg+xml':n.endsWith('js')?'text/javascript':n.endsWith('css')?'text/css':'text/html'});
    });
    await page.addInitScript(()=>{let i=0;Math.random=()=>[0.12,0.83,0.53,0.17,0.67,0.42][i++%6]});
    await page.goto('http://game.invalid/');
    await page.locator('#start').click();
    for(let i=0;i<(mobile?2:16);i++){
      if(i%4===2||mobile&&i)await page.evaluate(()=>{if(active>=0)hit(active)});
      await page.waitForTimeout(170);
      if(mobile&&i===1)await page.locator('#pause').click();
      const frame=await page.screenshot({type:'jpeg',quality:88});
      if(!mobile)await writeFile(join(tmp,'frame-'+i+'.jpg'),frame);
      if(i===0)images[mobile?'phone.jpg':'play.jpg']=frame;
      if(mobile&&i===1||!mobile&&i===8)images[mobile?'phone2.jpg':'second.jpg']=frame;
    }
    await page.close();
  }
  const art=Buffer.from(files['assets/Hero.svg']);
  async function promo(w,h){
    const bg=await sharp(Buffer.from(files['assets/meadow.svg'])).resize(w,h).png().toBuffer();
    const badger=await sharp(art,{density:200}).resize({height:Math.floor(h*.8)}).png().toBuffer();
    return sharp(bg).composite([{input:badger,gravity:'center'}]).png().toBuffer();
  }
  images['icon.png']=await promo(512,512);
  images['cover.png']=await promo(800,470);
  images['showcase.jpg']=await sharp(await promo(1560,520)).jpeg().toBuffer();
  function encode(name,args){
    const path=join(tmp,name);
    execFileSync(mediaTool('ffmpeg'),['-nostdin','-loglevel','error',...args,'-threads','2','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',path],{windowsHide:true,timeout:30000});
    return readFile(path);
  }
  const video=await encode('good.mp4',['-framerate','4','-i',join(tmp,'frame-%d.jpg')]);
  const black=await encode('black.mp4',['-f','lavfi','-i','color=black:s=320x180:r=4:d=4']);
  for(let v=1;v<=4;v++){
    const m=structuredClone(manifest),media={...images,'game.mp4':video};
    const game={...files,'release.txt':'Медоеды · '+v};
    if(v!==1){
      m.languages.push('en');
      m.texts.en={title:'Honey Badgers!',about:'Nine burrows hide quick little honey badgers. Score as many points as you can in an endless chase and try to beat your best score.',
        howTo:'Tap a badger before it hides in the meadow. You can also press the keys from 1 to 9. Each missed badger costs one life and the game ends after three misses.'};
    }
    if(v===1){
      m.rating='9+';m.languages.push('en');m.categories.push('Гонки','Пазлы');
      m.texts.ru.title='МЕДОЕДЫ';m.texts.ru.about='Заходи на https://example.invalid';
      m.assets.mobile.pop();media['second.jpg']=media['play.jpg'];media['game.mp4']=black;
    }
    if(v===1||v===2||v===4)media['cover.png']=await promo(640,360);
    if(v===2){
      media['phone2.jpg']=media['play.jpg'];m.texts.ru.short='а'.repeat(71);
      game['game.js']+='\nsetTimeout(()=>{throw Error("Badger preview unavailable")},30)';
    }
    await pack('release-'+v,game);
    await pack('media-'+v,{'metadata.json':JSON.stringify(m,null,2),...media});
  }
}finally{await browser.close();await rm(tmp,{recursive:true,force:true,maxRetries:3})}
console.log('GameCheck · 4 игры, 4 комплекта, 4 сборки JS');
