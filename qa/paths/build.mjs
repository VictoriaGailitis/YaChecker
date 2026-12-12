export async function pathBuilds(source,pack){
  for(const v of [1,2,3,4,5,'drift','guard']){
    const block=v==='guard',hidden=v===3;
    const f={...source};
    const controls=`
    <div class="tools">
      <button id="prefs" title="Настройки">⚙</button>
      <button id="tips" aria-label="Помощь">?</button>
    </div>
    <dialog id="sheet">
      <section id="options" hidden>
        <h2>Настройки</h2>
        <p>Здесь можно изменить параметры игры.</p>
        <div class="scroller">
          <div class="spacer">Управление · мышь и касание</div>
          ${hidden?'':`<button id="audio" ${block?'aria-label="Звук"':''}>${block?'Купить бонус':v===2?'Аудио':'Звук'}</button>`}
        </div>
      </section>
      <section id="levels" hidden>
        <h2>${v==='drift'?'Выбор персонажа':'Громкость'}</h2>
        <p>Звуки поляны</p>
        <input type="range" aria-label="Громкость эффектов" value="60">
      </section>
      <section id="guide" hidden>
        <h2>Помощь</h2>
        <p>Что делать на поляне?</p>
        <button id="read">Правила</button>
        ${block?'<button id="twin">Rules</button><button id="mystery"><span></span></button>':''}
      </section>
      <section id="guideText" hidden>
        <h2>Правила игры</h2>
        <p>Лови медоедов и ставь рекорды. Три промаха завершают игру.</p>
      </section>
      <button id="exitSheet" hidden>Назад</button>
    </dialog>`;
    f['index.html']=f['index.html'].replace('<section id="menu">','<section id="menu">'+controls)
      .replace('</head>','<script defer src="pages.js"></script></head>');
    if(v!==1&&v!==2)f['assets/audio.json']='{"volume":60}';
    f['style.css']+=`
    .tools{position:fixed;top:12px;${v===1?'right':'left'}:15px;display:flex;gap:10px;z-index:2}
    .tools button,#sheet button{font:900 18px Arial;color:#51253b;background:#ffce48;border:3px solid #51253b;box-shadow:0 3px #51253b;border-radius:18px;padding:9px 20px}
    .tools button{width:44px;height:44px;padding:0;font-size:26px}
    #sheet{border-radius:28px;border:5px solid #51253b;background:#fff7dc;color:#51253b;width:min(360px,90vw);padding:20px}
    #sheet::backdrop{background:rgba(30,22,40,.6)}
    #sheet h2{font:900 28px Arial;margin:0}
    #sheet p,.spacer{font:600 16px Arial;line-height:1.45}
    #sheet button{margin:10px 2px}
    #sheet input{width:90%;accent-color:#f47026}
    .scroller{max-height:130px;overflow:auto}
    .spacer{padding:12px;background:#ffebaf;border-radius:14px;${v===2?'height:235px':''}}
    #levels{padding-bottom:16px}
    `;
    f['pages.js']=`(()=>{
      const el=id=>document.getElementById(id);
      function show(id){
        for(const s of el('sheet').querySelectorAll('section'))s.hidden=s.id!==id;
        el('exitSheet').hidden=!['guideText','levels'].includes(id);
        if(!el('sheet').open)el('sheet').showModal();
        el('sheet').querySelector('.scroller').scrollTop=0;
      }
      el('prefs').onclick=()=>show('options');
      el('tips').onclick=()=>show('guide');
      el('exitSheet').onclick=()=>el('sheet').close();
      if(el('audio'))el('audio').onclick=function openAudio(){
        show('levels');
        ${block?"throw Error('Forbidden action')":''}
        ${v===1||v===5?"if(innerWidth>500)throw Error('Audio mixer unavailable');":''}
        if(innerWidth<500)fetch('assets/audio.json');
      };
      el('read').onclick=()=>{
        show('guideText');
        ${block?"throw Error('Ambiguous action')":''}
        ${v===2?"if(innerWidth>500)Promise.reject(Error('Rules unavailable'));":''}
        ${v===3?"fetch('assets/audio.json');":''}
      };
    })();`;
    await pack('paths-'+v,f);
  }
}
