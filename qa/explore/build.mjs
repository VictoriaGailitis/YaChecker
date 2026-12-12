import {readFile} from 'node:fs/promises';
const read=async url=>(await readFile(new URL(url,import.meta.url),'utf8')).replaceAll('\r\n','\n');
export async function exploreBuilds(source,pack){
  const html=await read('../graphics/index.html');
  const common=await read('../graphics/game.js');
  const renderer=await read('../graphics/webgl.js');
  const phaser=import.meta.resolve('phaser/package.json');
  const files={
    'index.html':html.replace('<script src="game.js"', '<script src="engine.js"></script><script src="game.js"'),
    'engine.js':await read(new URL('dist/phaser.min.js',phaser)),'LICENSE.md':await read(new URL('LICENSE.md',phaser)),
    'assets/hero.svg':source['assets/Hero.svg'],'assets/meadow.svg':source['assets/meadow.svg']
  };
  for(const broken of [true,false]){
    const game=common.replace("if(screen!=='play'){if(Math.abs(x)<158&&Math.abs(y-207)<45)play();return}","if(screen!=='play')return")
      .replace("text('★  Рекорд   '+record,0,313,33", (broken?'if(width>480)':'')+"text('Настройки',0,313,33");
    const draw=renderer.replace('keyboard:false,mouse:false,touch:false','keyboard:false,mouse:true,touch:true')
      .replace('scene.add.text(px(x)','const caption=scene.add.text(px(x)')
      .replace('padding:{y:5}}).setOrigin(.5);', 'padding:{y:5}}).setOrigin(.5);\n'+
        '          if(value==="Играть"||value==="Ещё раз"){\n'+
        (broken?'            if(width<480)caption.setInteractive(new Phaser.Geom.Rectangle(250,0,100,55),Phaser.Geom.Rectangle.Contains);else ':'            ')+
        'caption.setInteractive(); caption.on("pointerdown",play);\n'+
        '          }else if(value==="Настройки")caption.setInteractive().on("pointerdown",()=>caption.setText("Звук включён"));');
    await pack(broken?'explore-broken':'explore-fixed',{...files,'game.js':game+'\n'+draw});
  }
  const pixi=import.meta.resolve('pixi.js');
  await pack('explore-pixi',{'index.html':files['index.html'],'engine.js':await read(new URL('../dist/pixi.min.js',pixi)),
    'LICENSE.txt':await read(new URL('../LICENSE',pixi)),'game.js':await read('pixi.js')});
  const doc='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Проверка перехода</title><script src="/sdk.js"></script><style>body{margin:0;background:#25314e;display:grid;place-content:center;height:100dvh}button{color:white;background:#5462cc;padding:22px 55px;font:700 26px Arial;border:none;border-radius:18px}</style><body>';
  for(const [name,body] of Object.entries({
    idle:'<button>Играть</button>',
    unsafe:'<button onclick="throw Error(1)">Купить</button><button onclick="throw Error(2)">Удалить прогресс</button><button aria-label="Play" onclick="throw Error(3)">Купить бонус</button>',
    error:'<button onclick="throw Error(\'После нажатия\')">Играть</button>',
    contrast:'<button style="background:#ddd;color:#eee">Start</button>',
    ambiguous:'<button>Play</button><button>Start</button>'
  }))await pack('explore-'+name,{'index.html':doc+body+'<script>YaGames.init().then(s=>s.features.LoadingAPI.ready())</script></body></html>'});
}
