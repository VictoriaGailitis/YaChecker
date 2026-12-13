const fs=require('node:fs'),path=require('node:path'),zip=require('jszip');
const root=process.argv[2];
(async()=>{
 const v1=await zip.loadAsync(fs.readFileSync('qa/builds/v1.zip'));
 fs.mkdirSync(path.join(root,'Медоеды','assets'),{recursive:true});
 for(const key of ['index.html','game.js','style.css','assets/Hero.svg','assets/meadow.svg']){
   fs.writeFileSync(path.join(root,'Медоеды',key),await v1.file(key).async('nodebuffer'));
 }
 fs.mkdirSync(path.join(root,'user','User'),{recursive:true});
 fs.writeFileSync(path.join(root,'user','User','settings.json'),JSON.stringify({
 'window.title':'YaChecker · Медоеды  —  ${activeEditorShort}',
 'window.zoomLevel':1,'window.restoreWindows':'none','window.menuBarVisibility':'hidden','window.commandCenter':false,
 'window.newWindowDimensions':'inherit','workbench.startupEditor':'none','workbench.colorTheme':'Default Dark Modern',
 'workbench.secondarySideBar.defaultVisibility':'hidden','workbench.editor.showTabs':'multiple','workbench.tips.enabled':false,
 'workbench.layoutControl.enabled':false,'workbench.tree.indent':12,'workbench.activityBar.location':'hidden',
 'workbench.panel.defaultLocation':'bottom','workbench.editor.enablePreview':false,'workbench.editor.empty.hint':'hidden',
 'workbench.editor.showEmptyHint':false,'workbench.settings.enableNaturalLanguageSearch':false,
 'security.workspace.trust.enabled':false,'extensions.ignoreRecommendations':true,'extensions.autoUpdate':false,
 'chat.disableAIFeatures':true,'editor.minimap.enabled':false,'editor.fontSize':18,'editor.lineHeight':26,
 'editor.lineNumbersMinChars':3,'editor.stickyScroll.enabled':false,'editor.cursorBlinking':'solid',
 'editor.renderWhitespace':'none','editor.wordWrap':'off','editor.scrollBeyondLastLine':true,
 'files.autoSave':'off','git.enabled':false,'javascript.validate.enable':false,'typescript.validate.enable':false,
 'files.exclude':{'**/.git':true},'telemetry.telemetryLevel':'off','breadcrumbs.enabled':false
 },null,2));
})();
