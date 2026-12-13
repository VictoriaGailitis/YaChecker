# Windows PowerShell 5.1 / PowerShell 7. By default diagnostics only.
[CmdletBinding()]
param(
  [Alias('Profile')][ValidateSet('Demo','Full')][string]$Variant='Demo',
  [switch]$Install,
  [switch]$Offline,
  [string]$StoreDir,
  [switch]$WithModel,
  [switch]$Start,
  [string]$Python=$env:PYTHON,
  [string]$ModelDir=$env:GAMECHECK_MODEL_DIR
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$full=$Variant -eq 'Full'
function Get-GameCheckCommand([string]$Name){
  $cmd=Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (!$cmd) {throw "Missing $Name. See docs/setup.md."}
  return $cmd.Source
}
function Invoke-GameCheckTool([string]$Program,[string[]]$Arguments){
  & $Program @Arguments
  if ($LASTEXITCODE -ne 0){throw "Command failed ($LASTEXITCODE): $Program $($Arguments[0])"}
}
function Test-GameCheckComponent([string]$Name){
  & $node 'scripts/doctor.mjs' $Name --quiet
  return $LASTEXITCODE -eq 0
}
Push-Location -LiteralPath $root
try {
  if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or ![Environment]::Is64BitOperatingSystem) {throw 'Windows x64 is required.'}
  $node=Get-GameCheckCommand 'node'
  $pnpm=Get-GameCheckCommand 'pnpm'
  $nodeVersion=& $node -p "process.version+' '+process.arch"
  $pnpmVersion=& $pnpm --version
  if ($nodeVersion -notmatch '^v24\.(\d+)\.\d+ x64$' -or [int]$Matches[1] -lt 10){throw "Need Node 24.10+ x64 (24.x), found $nodeVersion."}
  if ($pnpmVersion -notmatch '^11\.'){throw "Need pnpm 11, found $pnpmVersion."}
  Write-Output "Node $nodeVersion / pnpm $pnpmVersion / $Variant / install=$Install / model=$WithModel"
  if ($full -or $WithModel){
    $bundled=Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
    if (!$Python -and (Test-Path -LiteralPath $bundled)){$Python=$bundled}
    if (!$Python){
      $Python=(Get-Command python.exe -CommandType Application -All -ErrorAction SilentlyContinue |
        Where-Object { $_.Source -notmatch '\\WindowsApps\\' } | Select-Object -First 1).Source
    }
    if (!$Python){throw 'Use -Python C:\absolute\path\python.exe (CPython 3.12 x64 with pip).'}
    $env:PYTHON=Get-GameCheckCommand $Python
    Invoke-GameCheckTool $env:PYTHON @('-B','-c','import sys,pip; print(sys.version); sys.exit(0 if sys.version_info[:2]==(3,12) and sys.maxsize>2**32 else 1)')
  }
  if ($WithModel){
    if (!$ModelDir){
      $ModelDir=if (Test-Path -LiteralPath 'D:\') {'D:\GameCheck-Cache\t-decision-03bbed48'} else {Join-Path $root '.cache\t-decision'}
    }
    $env:GAMECHECK_MODEL_DIR=[IO.Path]::GetFullPath($ModelDir)
  }
  $checks=@('packages','chromium','fixtures')
  if ($full){$checks+=@('media','sdk','semgrep','metrics','clamav')}
  if ($WithModel){$checks+='model'}
  if ($Install){
    if ($Offline -and ($full -or $WithModel)){throw 'Offline installation is supported for Demo only.'}
    if ($full -or $WithModel){
      Get-GameCheckCommand 'curl.exe' | Out-Null
      Get-GameCheckCommand 'tar.exe' | Out-Null
    }
    # Keep all optional downloads sequential on small machines.
    $installArgs=@('install','--frozen-lockfile','--ignore-scripts')
    if ($Offline){$installArgs+='--offline'}
    if ($StoreDir){$installArgs+=@('--store-dir',$StoreDir)}
    Invoke-GameCheckTool $pnpm $installArgs
    if (!(Test-GameCheckComponent 'chromium')){
      if ($Offline){throw 'Chromium missing. Set PLAYWRIGHT_BROWSERS_PATH to your local cache.'}
      Invoke-GameCheckTool $pnpm @('browser')
    }
    if ($full){
      Invoke-GameCheckTool $pnpm @('deep:prepare')
      if (!(Test-GameCheckComponent 'media')){& (Join-Path $PSScriptRoot 'media-install.ps1')}
      if (!(Test-GameCheckComponent 'semgrep')){Invoke-GameCheckTool $pnpm @('semgrep:install')}
      if (!(Test-GameCheckComponent 'metrics')){
        Invoke-GameCheckTool $env:PYTHON @('-m','pip','install','--target','.cache/metrics','--only-binary=:all:','--no-cache-dir','--disable-pip-version-check','--upgrade','psutil==7.2.2')
      }
      if (!(Test-GameCheckComponent 'clamav')){
        if ($env:CLAMSCAN_PATH){throw 'Fix CLAMSCAN_PATH and its signature database or unset the variable.'}
        Invoke-GameCheckTool $pnpm @('av:install')
      }
    }
    if ($WithModel -and !(Test-GameCheckComponent 'model')){
      & (Join-Path $root 'experiments\rewards\setup.ps1') -Cache $env:GAMECHECK_MODEL_DIR -Python $env:PYTHON
    }
  }
  Invoke-GameCheckTool $node (@('scripts/doctor.mjs')+$checks)
  if ($Start){
    $serverArgs=@('src/server.ts')
    if ($WithModel){$serverArgs+='--ml'}
    Invoke-GameCheckTool $node $serverArgs
  }
}finally{Pop-Location}
