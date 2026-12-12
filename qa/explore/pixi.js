(async()=>{
  const app=new PIXI.Application();
  await app.init({canvas:document.querySelector('canvas'),background:0x25314e,width:innerWidth,height:innerHeight,preference:'webgl'});
  const caption=new PIXI.Text({text:'Start',style:{fontFamily:'Arial',fontSize:45,fill:0xffffff}});
  caption.position.set(innerWidth/2,innerHeight/2);
  caption.anchor.set(.5);
  caption.eventMode='static';
  caption.on('pointerdown',()=>{
    caption.text='Level 1';
    app.renderer.background.color=0x177345;
  });
  app.stage.addChild(caption);
  const api=await YaGames.init();
  api.features.LoadingAPI.ready();
})();
