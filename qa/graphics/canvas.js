const ctx=field.getContext('2d');
const images={};
function oval(x,y,w,h,color){
  ctx.fillStyle='#'+color.toString(16).padStart(6,'0');
  ctx.beginPath();ctx.ellipse(x,y,w/2,h/2,0,0,2*Math.PI);ctx.fill();
}
function pill(x,y,w,h){
  for(const [dy,d,color] of [[7,8,'#4d2139'],[0,4,'#4d2139'],[0,0,'#f56522'],[-5,-6,'#ff8b26']]){
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x-(w+d)/2,y+dy-(h+d)/2,w+d,h+d,42);ctx.fill();
  }
}
const renderer={
  start(){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);ctx.setTransform(scale,0,0,scale,center,mid)},
  end(){},oval,pill,
  image(key,x,y,w,h){ctx.drawImage(images[key],x-w/2,y-h/2,w,h)},
  text(value,x,y,size,color,stroke){
    ctx.font='900 '+size+'px Arial';ctx.textBaseline='middle';ctx.textAlign='center';
    ctx.lineJoin='round';ctx.fillStyle=color;
    if(stroke){
      ctx.lineWidth=stroke;ctx.strokeStyle=color.startsWith('#4')?'#fff9dd':'#4d2139';
      ctx.strokeText(value,x,y);
    }
    ctx.fillText(value,x,y);
  }
};
Promise.all(['meadow','hero'].map(async name=>{
  const image=images[name]=new Image();
  image.src='assets/'+name+'.svg';await image.decode();
})).then(()=>ready(renderer));
