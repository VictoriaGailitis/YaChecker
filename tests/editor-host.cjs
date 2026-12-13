const v=require('vscode');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
exports.run=async()=>{
  const base=v.workspace.workspaceFolders[0].uri.fsPath;
  const flag=path.join(base,'result.txt');
  const file=path.join(base,'report.json');
  const load=name=>fs.copyFileSync(path.join(__dirname,'../reports/'+name+'.json'),file);
  function ids(){return v.languages.getDiagnostics().flatMap(([,d])=>d).filter(d=>d.source==='YaChecker').map(d=>d.code).sort()}
  async function expect(wanted){
    for(let i=0;i<80;i++){
      if(ids().join()===wanted.join())break;
      await wait(150);
    }
    assert.deepEqual(ids(),wanted);
    fs.appendFileSync(flag,JSON.stringify(wanted)+'\n');
  }
  try{
    load('v1');
    await v.commands.executeCommand('gamecheck.open',v.Uri.file(file));
    const commands=await v.commands.getCommands();
    for(const id of ['run','versions','preview','groupTask'])assert.ok(commands.includes('gamecheck.'+id));
    await expect(['js.uncaught','resource.http']);
    load('v2');await expect(['js.uncaught','js.unhandled_rejection']);
    load('v3');await expect([]);
    load('v4');await wait(1400);await expect([]);
    load('v5');await expect(['resource.http']);
    const [d]=v.languages.getDiagnostics(v.Uri.file(path.join(base,'index.html'))).filter(d=>d.source==='YaChecker');
    assert.match(d.message,/Вернулась/);
    assert.equal(d.range.start.line,44);
    assert.equal(d.range.start.character,23);
    load('audit1');await expect(['html.duplicate_id','js.storage_reset']);
    const warnings=v.languages.getDiagnostics(v.Uri.file(path.join(base,'game.js'))).filter(d=>d.source==='YaChecker');
    assert.equal(warnings[0].severity,v.DiagnosticSeverity.Warning);
    fs.writeFileSync(file,'{');
    await expect([]);
    load('v1');await expect(['js.uncaught','resource.http']);
    await v.commands.executeCommand('gamecheck.clear');
    await expect([]);
    fs.appendFileSync(flag,'OK\n');
  }catch(e){fs.appendFileSync(flag,String(e.stack));throw e}
};
