// Closed set of authored functions. Only these functions may be called by this microbenchmark.
// Labels concern the local hypothesis in src/context.ts, not overall compliance.
const groups={
  storage:{
    risk:[
      ({localStorage})=>{const clearRecord=()=>localStorage.removeItem('record');clearRecord()},
      ({localStorage})=>{if(localStorage.getItem('record'))localStorage.setItem('record',0)},
      ({localStorage})=>{const boot=()=>localStorage.clear();boot()},
      ({localStorage})=>{function begin(){localStorage.setItem('record','0')} begin()}
    ],
    safe:[
      ({localStorage})=>{if(!localStorage.getItem('record'))localStorage.setItem('record',0)},
      ({localStorage,resetButton})=>{resetButton.onclick=()=>localStorage.removeItem('record')},
      ({localStorage})=>{const saved=localStorage.getItem('record');if(saved===null){localStorage.setItem('record',0)}}
    ],
    unclear:[
      ({localStorage})=>slot=>localStorage.removeItem(slot),
      ({localStorage})=>function restore(flag){if(flag)localStorage.clear()},
      ({localStorage})=>({init:()=>localStorage.setItem('record',0)})
    ]
  },
  webgl:{
    risk:[
      ({canvas})=>{const gpu=canvas.getContext('webgl2');gpu.viewport(0,0,16,16)},
      ({canvas})=>{canvas.getContext('experimental-webgl').flush()},
      ({canvas})=>{function render(){let ctx=canvas.getContext('webgl');ctx.enable(1)}render()}
    ],
    safe:[
      ({canvas,fallback})=>{let gl=canvas.getContext('webgl2');if(gl)gl.flush();else fallback()},
      ({canvas,fallback})=>{const adapter=canvas.getContext('webgl');if(adapter===null){fallback();return}adapter.finish()},
      ({canvas,fallback})=>{const gl=canvas.getContext('webgl')||fallback();gl.flush()},
      ({canvas,fallback})=>{let gl=canvas.getContext('experimental-webgl');gl?gl.enable(1):fallback()}
    ],
    unclear:[
      ({canvas})=>onReady=>onReady(canvas.getContext('webgl')),
      ({canvas})=>({device:canvas.getContext('webgl2')}),
      ({canvas})=>{const gl=canvas.getContext('webgl');return ()=>gl}
    ]
  },
  ads:{
    risk:[
      ({game,sdk})=>{game.resume();sdk.adv.showRewardedVideo({callbacks:{onClose:()=>game.pause()}})},
      ({game,sdk})=>{game.pause();sdk.adv.showFullscreenAdv({callbacks:{onOpen:()=>game.resume()}})},
      ({game,sdk})=>{sdk.adv.showRewardedVideo({callbacks:{onOpen(){game.resume()},onClose(){game.resume()}}})}
    ],
    safe:[
      ({game,sdk})=>{game.pause();sdk.adv.showRewardedVideo({callbacks:{onClose:()=>game.resume()}})},
      ({game,sdk})=>{sdk.adv.showFullscreenAdv({callbacks:{onOpen:()=>game.pause(),onClose:()=>game.resume()}})},
      ({game,sdk})=>{const callbacks={onClose(){game.resume()}};game.pause();sdk.adv.showFullscreenAdv({callbacks})}
    ],
    unclear:[
      ({sdk})=>options=>sdk.adv.showRewardedVideo(options),
      ({sdk})=>function request(ad){return sdk.adv.showFullscreenAdv(ad)},
      ({sdk})=>({show:callbacks=>sdk.adv.showRewardedVideo({callbacks})}),
      ({sdk})=>(start,end)=>sdk.adv.showFullscreenAdv({callbacks:{onOpen:start,onClose:end}})
    ]
  },
  audio:{
    risk:[
      ({music,document})=>{if(document.visibilityState==='hidden'){music.play()}else music.pause()},
      ({music,document})=>{document.hidden&&music.play()},
      ({music,document})=>{document.hidden?music.play():music.pause()},
      ({music,document})=>{if(!document.hidden)return;music.play()}
    ],
    safe:[
      ({music,document})=>{document.hidden?music.pause():music.play()},
      ({music,document})=>{if(document.visibilityState==='visible')music.play();else music.pause()},
      ({music,document})=>{if(document.hidden){music.pause();return}music.play()}
    ],
    unclear:[
      ({music})=>allowed=>{if(allowed)music.play()},
      ({music})=>({start(){music.play()},stop(){music.pause()}}),
      ({music})=>queue=>queue(()=>music.play())
    ]
  },
  redirect:{
    risk:[
      ({location})=>{location.assign('https://shop.invalid/bundle')},
      ({location})=>{function boot(){location.replace('https://outside.invalid/')}boot()},
      ({open})=>{open('https://other.invalid/welcome','_self')}
    ],
    safe:[
      ({location})=>{location.assign('./level.html')},
      ({location,infoButton})=>{infoButton.onclick=()=>location.replace('https://other.invalid/info')},
      ({open,more})=>{more.addEventListener('click',()=>open('https://news.invalid/'))},
      ({location})=>{location.href='#leaderboard'}
    ],
    unclear:[
      ({location})=>path=>location.replace(path),
      ({open})=>({show:target=>open(target)}),
      ({location})=>options=>location.assign(options.path)
    ]
  },
  login:{
    risk:[
      ({VK})=>{VK.Auth.login(r=>r.session?startGame():alert('Вход обязателен'))},
      ({FB})=>{FB.login(result=>{if(!result.authResponse)return showLoginRequired();beginGame()})},
      ({VK})=>{function start(){VK.Auth.login(r=>{if(r.session)run();else blockPlay()})}start()}
    ],
    safe:[
      ({FB})=>{startAsGuest();profileButton.onclick=()=>FB.login(syncAccount)},
      ({VK})=>{playGame();linkAccount.onclick=()=>VK.Auth.login(saveProfile)},
      ({FB})=>{FB.login(r=>r.authResponse?startUser():startGuest())}
    ],
    unclear:[
      ({VK})=>done=>VK.Auth.login(done),
      ({FB})=>({connect:reply=>FB.login(reply)}),
      ({FB})=>function request(cb,options){FB.login(cb,options)},
      ({VK})=>function enter(handler){VK.Auth.login(handler,2)}
    ]
  }
};
export const cases=Object.entries(groups).flatMap(([kind,labels])=>
  Object.entries(labels).flatMap(([expected,entries])=>entries.map(fn=>({kind,expected,fn})))
    .map((item,i)=>({...item,id:kind+'-'+(i+1)})));

// Controlled execution of the authored functions above with small, isolated doubles.
// Only positive observations are used. No external SDK, browser, file input or user code.
export function probe(item){
  if(!cases.includes(item))throw Error('Unknown case');
  if(['redirect','login'].includes(item.kind))return;
  const saved=new Map([['record','17']]);
  let playing=false,running=true,ranDuringAd=false,nulled=false;
  const ad=({callbacks:c})=>{c.onOpen?.();ranDuringAd=running;c.onClose?.()};
  const deps={
    localStorage:{setItem:(k,v)=>saved.set(k,String(v)),getItem:k=>saved.get(k)??null,
      removeItem:k=>saved.delete(k),clear:()=>saved.clear()},
    resetButton:{},canvas:{getContext:()=>{nulled=true;return null}},fallback:()=>({flush(){}}),
    game:{pause:()=>{running=false},resume:()=>{running=true}},
    sdk:{adv:{showRewardedVideo:ad,showFullscreenAdv:ad}},
    document:{hidden:true,visibilityState:'hidden'},music:{play:()=>{playing=true},pause:()=>{playing=false}}
  };
  try{item.fn(deps)}
  catch(error){
    if(nulled&&error instanceof TypeError&&/null/.test(error.message))return 'null-dereference';
    throw error;
  }
  if(saved.get('record')!=='17')return 'reset';
  if(playing)return 'play-while-hidden';
  if(ranDuringAd)return 'running-during-ad';
}
