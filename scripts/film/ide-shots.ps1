$ErrorActionPreference='Stop'
$root=(Get-Location).Path
$code=Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'
$dest=Join-Path $root '.test-data\film'
$dir=Join-Path $dest ('ide-'+[guid]::NewGuid().ToString('N'))
$game=Join-Path $dir 'Медоеды'
node scripts/film/ide-setup.cjs $dir
if ($LASTEXITCODE) {throw 'Failed setup'}
$argsList=@('--disable-extensions','--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-telemetry','--disable-updates','--disable-gpu','--disable-crash-reporter',
 '--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--disable-backgrounding-occluded-windows','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion',
 ('--user-data-dir="'+$dir+'\user"'),('--extensions-dir="'+$dir+'\extensions"'),
 ('--extensionDevelopmentPath="'+$root+'\editor"'),('--extensionTestsPath="'+$PSScriptRoot+'\ide-test.cjs"'),('"'+$game+'"'))
$p=Start-Process -FilePath $code -WindowStyle Hidden -ArgumentList $argsList -PassThru
Write-Output "$($p.Id) $dir"
node scripts/film/ide-grab.cjs $dir
if(!$p.WaitForExit(29000)){throw 'Timeout'}
if(Test-Path "$dir\flow.log"){Get-Content "$dir\flow.log" -Encoding utf8}
if($LASTEXITCODE -or $p.ExitCode){throw 'Failed test'}
