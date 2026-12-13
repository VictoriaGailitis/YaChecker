const vscode=require('vscode'), fs=require('node:fs'), path=require('node:path');
const JSZip=require('jszip'), assert=require('node:assert/strict');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const root=path.resolve(__dirname,'../..');
const cmd=(...args)=>vscode.commands.executeCommand(...args);
exports.run=async()=>{
 const target=vscode.workspace.workspaceFolders[0].uri.fsPath;
 const session=path.dirname(target);
 const file=name=>path.join(target,name);
 const uri=name=>vscode.Uri.file(file(name));
 const log=(...args)=>fs.appendFileSync(path.join(session,'flow.log'),args.join(' ')+'\n');
 const step=async name=>{
   await cmd('notifications.clearAll').catch(()=>{});
   await wait(1050);log('step',name);
   fs.writeFileSync(path.join(session,'state'),name);
   for(let i=0;i<100;i++){if(fs.existsSync(path.join(session,name+'.done')))return;await wait(125)}
   throw Error('No capture '+name);
 };
 async function load(ver,filename,id){
   const report=path.join(root,'.test-data','film',ver+'.json');
   await cmd('gamecheck.open',vscode.Uri.file(report));
   for(let i=0;i<70;i++){
     const d=vscode.languages.getDiagnostics(uri(filename)).find(d=>d.source==='YaChecker'&&d.code===id);
     if(!d){await wait(100);continue}
     log(id,d.message);
     const point=d.range.start;
     if(ver==='v1')assert.equal(point.line===44&&point.character===23,true);
     const editor=await vscode.window.showTextDocument(uri(filename),{preview:false,selection:new vscode.Range(point,point)});
     await cmd('gamecheck.cards.focus');await wait(450);
     await cmd('workbench.action.focusActiveEditorGroup');
     await cmd('workbench.actions.view.problems');await wait(500);
     await cmd('workbench.action.focusActiveEditorGroup');
     await wait(300);
     const text=editor.document.lineAt(point.line).text;
     const value=ver==='v1'?'assets/hero.svg':'Promise.reject';
     const col=text.indexOf(value);
     assert.ok(col>0,'Expected source '+value);
     editor.selection=new vscode.Selection(point.line,col,point.line,col+value.length);
     editor.revealRange(d.range,vscode.TextEditorRevealType.InCenter);
     return editor;
   }
   throw Error('No diagnostic '+id);
 }
 try{
   log('ready');
   await vscode.window.showTextDocument(uri('index.html'),{preview:false});
   await cmd('workbench.explorer.fileView.focus');
   await cmd('workbench.action.focusActiveEditorGroup');
   await wait(1000);
   await step('fix');await wait(850);
   const before=await load('v1','index.html','resource.http');
   await wait(2350);
   const previous=before.selection;
   await cmd('cursorLeft');await wait(450);
   for(let i=0;i<7;i++){await cmd('cursorRight');await wait(115)}
   await cmd('cursorRightSelect');await wait(720);
   await cmd('type',{text:'H'});await wait(800);
   await before.document.save();
   assert.ok(before.document.lineAt(44).text.includes('assets/Hero.svg'));
   before.selection=previous;
   await wait(1800);
   await step('fix-end');
   await cmd('workbench.action.closeAllEditors');
   await cmd('gamecheck.clear');
   const v2=await JSZip.loadAsync(fs.readFileSync(path.join(root,'qa/builds/v2.zip')));
   for(const key of ['index.html','game.js','style.css','assets/Hero.svg','assets/meadow.svg']){
     fs.writeFileSync(file(key),await v2.file(key).async('nodebuffer'));
   }
   await vscode.window.showTextDocument(uri('game.js'),{preview:false});
   await wait(500);
   await step('show');
   const current=await load('v2','game.js','js.unhandled_rejection');
   await wait(1850);
   await cmd('editor.action.showHover');
   await wait(2400);
   await step('show-end');log('OK');
 }catch(e){log(e.stack);throw e}
};
