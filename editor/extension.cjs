const v=require('vscode');
const fs=require('node:fs');
const {readReport,parseReport,prompt,combined,frames}=require('./core.cjs');
const {localApi,scopes,inside,inventory,snapshot}=require('./api.cjs');
const path=require('node:path');
exports.activate=ctx=>{
  const diagnostics=v.languages.createDiagnosticCollection('YaChecker');
  const changes=new v.EventEmitter();
  const api=localApi();
  const history=()=>ctx.workspaceState.get('gamecheck.versions',[]);
  let current,file,root,timer,job,shots=[],watcher,controller;
  const tree=v.window.createTreeView('gamecheck.cards',{treeDataProvider:{
    onDidChangeTreeData:changes.event,getChildren:item=>item?[]:current?.cards||[],
    getTreeItem(card){
      const item=new v.TreeItem(card.fields.title);
      item.description=card.fields.status;
      item.tooltip=card.message;
      item.contextValue=card.active?'issue':'history';
      item.iconPath=new v.ThemeIcon(card.active?(card.review?'warning':'error'):card.change==='resolved'?'pass':'question');
      item.command={command:'gamecheck.show',title:'Карточка',arguments:[card]};
      return item;
    }
  }});
  function reset(){
    diagnostics.clear();current=undefined;tree.message=undefined;tree.description=undefined;changes.fire();
  }
  function clear(){
    controller?.abort();watcher?.dispose();watcher=undefined;job=undefined;shots=[];
    if(file)fs.unwatchFile(file,changed);
    clearTimeout(timer);file=undefined;reset();
  }
  function render(stale=false){
      diagnostics.clear();
      const groups=new Map();
      for(const c of current.cards){
        if(!c.pos||stale)continue;
        const {file:target,line,column}=c.pos;
        const range=new v.Range(line-1,column-1,line-1,column);
        const d=new v.Diagnostic(range,c.message,c.review?v.DiagnosticSeverity.Warning:v.DiagnosticSeverity.Error);
        d.source='YaChecker';d.code=c.fields.id;
        if(!groups.has(target))groups.set(target,[]);
        groups.get(target).push(d);
      }
      for(const [target,entries] of groups)diagnostics.set(v.Uri.file(target),entries);
      current.stale=stale;
      tree.description=job?job.projectId+' · '+job.sha256.slice(0,8):current.name;
      tree.message=(stale?'Сборка изменилась. Позиции скрыты. ':job?'Версия совпадает. ':'Версия JSON не сверена. ')+
        'Ошибки · '+current.cards.filter(c=>c.active&&!c.review).length+
        '     Вручную · '+current.cards.filter(c=>c.active&&c.review).length;
      changes.fire();
      return current.runId;
  }
  function refresh(){
    if(job)return load(job);
    if(!file)return;
    reset();
    try{
      current=readReport(file,root);
      return render();
    }catch(e){reset();tree.message='Не удалось открыть отчёт. '+e.message.slice(0,160)}
  }
  function changed(){clearTimeout(timer);timer=setTimeout(refresh,200)}
  async function open(uri){
    const folders=v.workspace.workspaceFolders||[];
    const folder=folders.length===1?folders[0]:await v.window.showWorkspaceFolderPick();
    if(!folder||folder.uri.scheme!=='file')return v.window.showWarningMessage('Откройте локальную папку с исходниками игры.');
    const pick=uri instanceof v.Uri?uri:(await v.window.showOpenDialog({canSelectMany:false,filters:{YaChecker:['json']}}))?.[0];
    if(!pick||pick.scheme!=='file')return;
    clear();file=pick.fsPath;root=folder.uri.fsPath;
    fs.watchFile(file,{persistent:false,interval:750},changed);
    return refresh();
  }
  async function show(card){
    if(!current?.cards.includes(card))return;
    if(card.pos&&!current.stale){
      const {file:target,line,column}=card.pos;
      const point=new v.Position(line-1,column-1);
      await v.window.showTextDocument(v.Uri.file(target),{selection:new v.Range(point,point)});
    }else{
      await v.window.showTextDocument(await v.workspace.openTextDocument({language:'plaintext',content:card.message}));
    }
  }
  async function copy(card){
    if(!card)card=(await v.window.showQuickPick((current?.cards||[]).filter(c=>c.active)
      .map(c=>({label:c.fields.title,description:c.fields.location,card:c})),{placeHolder:'Выберите активную карточку'}))?.card;
    if(!card||!current?.cards.includes(card)||!card.active)return;
    await v.env.clipboard.writeText(prompt(card));
    v.window.setStatusBarMessage('YaChecker · Задача скопирована',3000);
  }
  async function groupTask(){
    const source=current;
    const items=(source?.cards||[]).filter(c=>c.active).map(card=>({
      label:card.fields.title,description:card.fields.status,detail:card.fields.location,picked:!card.review,card
    }));
    if(!items.length)return v.window.showInformationMessage('Активных замечаний нет.');
    const picked=await v.window.showQuickPick(items,{canPickMany:true,placeHolder:'Выберите связанные карточки для одной задачи'});
    if(!picked?.length||current!==source)return;
    await v.env.clipboard.writeText(combined(picked.map(i=>i.card)));
    v.window.setStatusBarMessage('YaChecker · Скопирована задача по '+picked.length+' карточкам',3500);
  }
  function dirty(folder){
    return v.workspace.textDocuments.some(d=>d.uri.scheme==='file'&&d.isDirty&&inside(folder,d.uri.fsPath));
  }
  async function run(){
    if(!v.workspace.isTrusted)throw Error('Для проверки нужна доверенная папка.');
    const folder=(await v.window.showOpenDialog({title:'Готовая HTML5-игра с index.html внутри рабочей папки',
      canSelectFolders:true,canSelectFiles:false,canSelectMany:false,defaultUri:v.workspace.workspaceFolders?.[0]?.uri}))?.[0];
    if(!folder)return;
    const workspace=v.workspace.getWorkspaceFolder(folder);
    if(!workspace||folder.scheme!=='file')throw Error('Выберите локальную папку сборки внутри открытого проекта.');
    const plan=await inventory(workspace.uri.fsPath,folder.fsPath);
    const prev=history().find(j=>j.root===plan.root);
    const title=await v.window.showInputBox({title:'Проект YaChecker',prompt:'Для сравнения версий сохраните проект и сценарий.',
      value:prev?.projectId||path.basename(plan.root),validateInput:s=>!s.trim()||s.length>80||/[\\/\x00-\x1f]/.test(s)?'Введите имя проекта без слешей, до 80 символов.':null});
    if(!title)return;
    const choices=Object.entries(scopes).map(([scope,label])=>({scope,label,description:scope===prev?.scope?'Последний выбор':''}));
    const choice=await v.window.showQuickPick(choices.sort((a,b)=>Number(!!b.description)-Number(!!a.description)),{title:'Сценарий проверки · с ClamAV'});
    if(!choice)return;
    const files=plan.files.map(f=>({label:f.rel,description:f.size+' Б'}));
    const next=await v.window.showQuickPick([{label:'Продолжить со всеми файлами ниже',accept:true},...files,
      ...plan.skipped.map(rel=>({label:rel,description:'ПРОПУЩЕНО'}))],
      {title:'Состав ZIP · '+files.length+' файлов, пропущено '+plan.skipped.length,placeHolder:'Просмотрите список и выберите первую строку для продолжения'});
    if(!next?.accept)return;
    const approve='Проверить сборку';
    if(await v.window.showWarningMessage('Отправить сборку в локальный YaChecker?',{modal:true,
      detail:[plan.root,title+' · '+choice.label,files.length+' файлов, '+plan.bytes+' байт. Пропущено '+plan.skipped.length+'.',
        'Только для своих проверенных игр без секретов. YaChecker на 127.0.0.1:4173 запустит код после сканирования ClamAV.'].join('\n')},approve)!==approve)return;
    if(dirty(plan.root))throw Error('Сохраните изменения в сборке до запуска.');
    return load(null,{plan,scope:choice.scope,projectId:title.trim().normalize()});
  }
  async function load(selected,upload){
    if(controller)throw Error('Дождитесь текущей проверки.');
    const build=selected||upload.plan;
    if(!v.workspace.isTrusted||!v.workspace.workspaceFolders?.some(f=>f.uri.scheme==='file'&&f.uri.fsPath===build.workspace))
      throw Error('Откройте доверенный проект этой сборки.');
    clear();
    const ctrl=controller=new AbortController();
    try{
      return await v.window.withProgress({title:'YaChecker',location:v.ProgressLocation.Notification,cancellable:true},async(progress,token)=>{
        const listener=token.onCancellationRequested(()=>ctrl.abort());
        try{
          if(upload){
            progress.report({message:'Упаковка папки'});
            const game=await snapshot(upload.plan,true);
            ctrl.signal.throwIfAborted();
            progress.report({message:'Передача локальному серверу'});
            const row=await api.submit(game,upload.projectId,upload.scope,ctrl.signal);
            selected={...row,workspace:build.workspace,root:build.root,when:Date.now()};
            await ctx.workspaceState.update('gamecheck.versions',[selected,...history()].slice(0,20));
          }
          const r=await api.report(selected,message=>progress.report({message}),ctrl.signal);
          progress.report({message:'Сверка файлов сборки'});
          let stale=false;
          try{
            const now=await snapshot(await inventory(selected.workspace,selected.root));
            stale=now.sourceHash!==selected.sourceHash||dirty(selected.root);
          }catch{stale=true}
          ctrl.signal.throwIfAborted();
          root=selected.root;
          current=parseReport(r,root);
          shots=frames(r);
          job=selected;
          watcher=v.workspace.createFileSystemWatcher(new v.RelativePattern(v.Uri.file(root),'**/*'));
          for(const event of ['onDidCreate','onDidChange','onDidDelete'])watcher[event](markStale);
          const id=render(stale);
          if(r.scan?.status!=='clean')v.window.showWarningMessage('ClamAV не подтвердил чистоту сборки. Откройте отчёт YaChecker.');
          await v.commands.executeCommand('gamecheck.cards.focus');
          return id;
        }finally{listener.dispose()}
      });
    }catch(e){
      if(ctrl.signal.aborted)return v.window.showInformationMessage('Ожидание остановлено. Отправленное задание продолжает выполняться на сервере.');
      throw e;
    }finally{controller=undefined}
  }
  function markStale(uri){
    if(job&&current&&!current.stale&&uri.scheme==='file'&&inside(job.root,uri.fsPath))render(true);
  }
  async function versions(){
    const entries=history().map(j=>({label:j.projectId+' · '+scopes[j.scope],description:new Date(j.when).toLocaleString(),
      detail:j.root+' · '+j.sha256.slice(0,12),j}));
    if(!entries.length)return v.window.showInformationMessage('В этом проекте ещё нет запусков из VS Code.');
    const picked=await v.window.showQuickPick(entries,{title:'Последние запуски YaChecker'});
    if(picked)return load(picked.j);
  }
  async function preview(){
    if(!job||!shots.length)return v.window.showInformationMessage('Снимки доступны для запусков из VS Code, дошедших до браузера.');
    const source=job;
    const shot=await v.window.showQuickPick(shots,{title:'Кадры запуска · '+job.sha256.slice(0,8)});
    if(!shot||source!==job)return;
    const bytes=await api.frame(job.runId,shot.name);
    const panel=v.window.createWebviewPanel('gamecheck.frame','YaChecker · '+source.sha256.slice(0,8)+' · '+shot.label,
      v.ViewColumn.Beside,{enableScripts:false,localResourceRoots:[]});
    panel.webview.html='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:">'+
      '<img alt="Кадр из игры" width="100%" src="data:image/png;base64,'+bytes.toString('base64')+'">';
  }
  ctx.subscriptions.push(tree,diagnostics,changes,{dispose:clear},v.workspace.onDidChangeTextDocument(e=>{if(e.contentChanges.length)markStale(e.document.uri)}));
  for(const [name,fn] of Object.entries({open,refresh,clear,show,copy,run,versions,preview,groupTask})){
    ctx.subscriptions.push(v.commands.registerCommand('gamecheck.'+name,async(...args)=>{
      try{return await fn(...args)}
      catch(e){v.window.showErrorMessage('YaChecker · '+String(e.message).slice(0,280))}
    }));
  }
  ctx.subscriptions.push(v.workspace.onDidChangeWorkspaceFolders(clear));
};
