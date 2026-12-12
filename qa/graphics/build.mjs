import {readFile} from 'node:fs/promises';
const read=async path=>(await readFile(new URL(path,import.meta.url),'utf8')).replaceAll('\r\n','\n');
export async function graphicsBuilds(source,pack){
  const html=await read('index.html'),game=await read('game.js');
  const canvas=await read('canvas.js'),gl=await read('webgl.js');
  const packageUrl=import.meta.resolve('phaser/package.json');
  const phaser=await read(new URL('dist/phaser.min.js',packageUrl));
  const license=await read(new URL('LICENSE.md',packageUrl));
  const variants={
    'canvas-good':{},
    'canvas-clipped':{css:'@media(max-width:480px){canvas{position:relative;left:75px}}'},
    'canvas-text-overflow':{edit:js=>js.replace('0,205,45','width<480?width/scale/2-18:0,205,45')},
    'canvas-overlay':{css:'@media(max-width:480px){#banner{position:fixed;inset:60% 0 9%;background:#412945;color:#ffdb73;font:bold 23px Arial;display:grid;place-items:center}}',
      body:'<aside id="banner">Скоро обновление</aside>'},
    'canvas-blank':{edit:js=>js.replace('paint.end();','paint.end(); if(width<480){ctx.resetTransform();ctx.fillStyle="#20314f";ctx.fillRect(0,0,width,height)}')},
    'canvas-animation':{edit:js=>js.replace("image('hero',0,-84","image('hero',0,-84+Math.sin(performance.now()/230)*8")+
      '\nsetInterval(()=>{if(paint&&screen==="menu")draw()},100);'},
    'canvas-hidden':{css:'@media(max-width:480px){canvas{opacity:0}}'},
    'canvas-aspect':{css:'@media(max-width:480px){canvas{height:70dvh}}'},
    'canvas-fixed':{edit:js=>'// Rebuilt menu\n'+js},
    'webgl-good':{},
    'webgl-context-lost':{edit:js=>js.replace('const scene=this;', 'const scene=this;\n      if(width<480)setTimeout(()=>scene.game.renderer.gl.getExtension("WEBGL_lose_context")?.loseContext(),350);')},
    'webgl-overlay':{css:'@media(max-width:480px){#banner{position:fixed;inset:58% 0 12%;background:#401f42;color:white;display:grid;place-items:center;font:bold 26px Arial}}',
      body:'<aside id="banner">Обновление игры</aside>'},
    'webgl-fixed':{edit:js=>'// Rebuilt WebGL game\n'+js}
  };
  for(const [name,{edit,body,css}] of Object.entries(variants)){
    const webgl=name.startsWith('webgl-');
    const js=game+'\n'+(webgl?gl:canvas);
    const files={
      'index.html':html.replace('</style>',(css||'')+'\n  </style>').replace('</canvas>','</canvas>\n  '+(body||'')+
        (webgl?'<script src="phaser.min.js"></script>':'')),
      'game.js':edit?edit(js):js,
      'assets/hero.svg':source['assets/Hero.svg'],'assets/meadow.svg':source['assets/meadow.svg']
    };
    if(webgl){files['phaser.min.js']=phaser;files['LICENSE.md']=license}
    await pack(name,files);
  }
}
