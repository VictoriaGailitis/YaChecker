$ErrorActionPreference='Stop'
$root=(Get-Location).Path
$code=Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'
if (!(Test-Path -LiteralPath $code)) { throw 'Expected local VS Code for Windows' }
$dir=Join-Path $root ('.test-data\editor-'+[guid]::NewGuid().ToString('N'))
$game=Join-Path $dir 'game'
New-Item -ItemType Directory -Path $game | Out-Null
Copy-Item -LiteralPath '.\qa\game\index.html','.\qa\game\game.js' -Destination $game
$argsList=@('--disable-extensions','--skip-welcome','--skip-release-notes','--disable-telemetry','--disable-updates','--disable-gpu','--disable-crash-reporter',
    ('--user-data-dir="'+$dir+'\user"'),('--extensions-dir="'+$dir+'\extensions"'),
    ('--extensionDevelopmentPath="'+$root+'\editor"'),('--extensionTestsPath="'+$root+'\tests\editor-host.cjs"'),('"'+$game+'"'))
$p=Start-Process -FilePath $code -WindowStyle Hidden -ArgumentList $argsList -PassThru
if (!$p.WaitForExit(90000)) {throw "Timeout. Inspect $dir"}
$marker=Join-Path $game 'result.txt'
Get-Content -LiteralPath $marker
if ($p.ExitCode -ne 0 -or (Get-Content -LiteralPath $marker -Tail 1) -ne 'OK'){throw "Extension failed. Inspect $dir"}
