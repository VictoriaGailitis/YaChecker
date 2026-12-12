const px=x=>center+x*scale,py=y=>mid+y*scale;
new Phaser.Game({
  type:Phaser.WEBGL,canvas:field,width,height,backgroundColor:'#72daff',
  banner:false,audio:{noAudio:true},input:{keyboard:false,mouse:false,touch:false,gamepad:false},
  scene:{
    preload(){
      this.load.svg('hero','assets/hero.svg',{width:320,height:286});
      this.load.svg('meadow','assets/meadow.svg',{width:1440,height:900});
    },
    create(){
      const scene=this;
      ready({
        start(){scene.children.removeAll(true)},
        end(){},
        image(key,x,y,w,h){scene.add.image(px(x),py(y),key).setDisplaySize(w*scale,h*scale)},
        oval(x,y,w,h,color){scene.add.ellipse(px(x),py(y),w*scale,h*scale,color)},
        pill(x,y,w,h){
          const g=scene.add.graphics();
          for(const [dy,d,c] of [[7,8,0x4d2139],[0,4,0x4d2139],[0,0,0xf56522],[-5,-6,0xff8b26]]){
            g.fillStyle(c).fillRoundedRect(px(x-(w+d)/2),py(y+dy-(h+d)/2),(w+d)*scale,(h+d)*scale,34*scale);
          }
        },
        text(value,x,y,size,color,stroke){
          scene.add.text(px(x),py(y),value,{fontFamily:'Arial',fontStyle:'bold',fontSize:Math.round(size*scale)+'px',
            color,stroke:color.startsWith('#4')?'#fff9dd':'#4d2139',strokeThickness:stroke*scale,padding:{y:5}}).setOrigin(.5);
        }
      });
    }
  }
});
