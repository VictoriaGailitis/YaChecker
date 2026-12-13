const {chromium}=require('playwright-core');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const session=process.argv[2];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const flag=path.join(session,'user','DevToolsActivePort');
const flow=path.join(session,'state');
(async()=>{
  for(let i=0;i<150;i++){
    if(fs.existsSync(flag))break;
    await wait(100);
  }
  if(!fs.existsSync(flag))throw Error('Missing debug port');
  const [port,id]=fs.readFileSync(flag,'utf8').trim().split(/\r?\n/);
  assert.ok(/^\d+$/.test(port)&&/^\/devtools\/browser\/[a-f0-9-]+$/.test(id));
  const b=await chromium.connectOverCDP('ws://127.0.0.1:'+port+id,{timeout:8000});
  let page;
  for(let i=0;i<170;i++){
    for(const p of b.contexts()[0].pages()){
      if(!p.url().startsWith('vscode-file://vscode-app/'))continue;
      const t=await p.title();
      if(t.includes('YaChecker')&&t.includes('Медоеды')){page=p;break}
    }
    if(page)break;
    await wait(100);
  }
  if(!page)throw Error('Renderer not found');
  await page.setViewportSize({width:1440,height:810});
  console.log('Renderer verified');
  const cdp=await page.context().newCDPSession(page);
  const source=path.join(__dirname,'../../.test-data/film/editor-live');
  fs.mkdirSync(source,{recursive:true});
  const frames=[];let which='',base=0;
  cdp.on('Page.screencastFrame',async ({data,sessionId})=>{
    void cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
    if(!which)return;
    const name=which+'-'+frames.length+'.jpg';
    fs.writeFileSync(path.join(source,name),Buffer.from(data,'base64'));
    frames.push([name,Date.now()-base]);
  });
  for(const name of ['fix','show']){
    for(let i=0;i<600;i++){
      if(fs.existsSync(flow)&&fs.readFileSync(flow,'utf8')===name)break;
      await wait(100);
    }
    assert.equal(fs.readFileSync(flow,'utf8'),name);
    frames.length=0;which=name;base=Date.now();
    await cdp.send('Page.startScreencast',{format:'jpeg',quality:96,maxWidth:1440,maxHeight:810,everyNthFrame:1});
    await wait(250);
    fs.writeFileSync(path.join(session,name+'.done'),'ok');
    for(let i=0;i<500;i++){
      if(fs.readFileSync(flow,'utf8')===name+'-end')break;
      await wait(100);
    }
    assert.equal(fs.readFileSync(flow,'utf8'),name+'-end');
    which='';await cdp.send('Page.stopScreencast');
    const duration=Date.now()-base;
    console.log(name,duration,frames.length);
    fs.writeFileSync(path.join(source,name+'.json'),JSON.stringify({duration,frames}));
    fs.writeFileSync(path.join(session,name+'-end.done'),'ok');
  }
  await b.close();
})().catch(e=>{console.error(e);process.exitCode=1;setTimeout(()=>process.exit(1),250)});
