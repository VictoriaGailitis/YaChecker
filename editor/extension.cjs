const v=require('vscode');
const fs=require('node:fs');
const {readReport,prompt}=require('./core.cjs');
exports.activate=ctx=>{
  const diagnostics=v.languages.createDiagnosticCollection('GameCheck');
  const changes=new v.EventEmitter();
  let current,file,root,timer;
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
    if(file)fs.unwatchFile(file,changed);
    clearTimeout(timer);file=undefined;reset();
  }
  function refresh(){
    if(!file)return;
    reset();
    try{
      current=readReport(file,root);
      const groups=new Map();
      for(const c of current.cards){
        if(!c.pos)continue;
        const {file:target,line,column}=c.pos;
        const range=new v.Range(line-1,column-1,line-1,column);
        const d=new v.Diagnostic(range,c.message,c.review?v.DiagnosticSeverity.Warning:v.DiagnosticSeverity.Error);
        d.source='GameCheck';d.code=c.fields.id;
        if(!groups.has(target))groups.set(target,[]);
        groups.get(target).push(d);
      }
      for(const [target,entries] of groups)diagnostics.set(v.Uri.file(target),entries);
      tree.description=current.name;
      tree.message='Ошибки · '+current.cards.filter(c=>c.active&&!c.review).length+
        '     Вручную · '+current.cards.filter(c=>c.active&&c.review).length;
      changes.fire();
      return current.runId;
    }catch(e){reset();tree.message='Не удалось открыть отчёт. '+e.message.slice(0,160)}
  }
  function changed(){clearTimeout(timer);timer=setTimeout(refresh,200)}
  async function open(uri){
    const folders=v.workspace.workspaceFolders||[];
    const folder=folders.length===1?folders[0]:await v.window.showWorkspaceFolderPick();
    if(!folder||folder.uri.scheme!=='file')return v.window.showWarningMessage('Откройте локальную папку с исходниками игры.');
    const pick=uri instanceof v.Uri?uri:(await v.window.showOpenDialog({canSelectMany:false,filters:{GameCheck:['json']}}))?.[0];
    if(!pick||pick.scheme!=='file')return;
    clear();file=pick.fsPath;root=folder.uri.fsPath;
    fs.watchFile(file,{persistent:false,interval:750},changed);
    return refresh();
  }
  async function show(card){
    if(!current?.cards.includes(card))return;
    if(card.pos){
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
    v.window.setStatusBarMessage('GameCheck · Задача скопирована',3000);
  }
  ctx.subscriptions.push(tree,diagnostics,changes,{dispose:clear});
  for(const [name,fn] of Object.entries({open,refresh,clear,show,copy})){
    ctx.subscriptions.push(v.commands.registerCommand('gamecheck.'+name,fn));
  }
  ctx.subscriptions.push(v.workspace.onDidChangeWorkspaceFolders(clear));
};
