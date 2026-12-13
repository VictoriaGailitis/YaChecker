param([string]$Python='python')
$ErrorActionPreference='Stop'
$cache=Join-Path $PSScriptRoot '..\.cache\temporal'
New-Item -ItemType Directory -Path $cache -Force|Out-Null
$file=Join-Path $cache 'temporal.zip'
if(!(Test-Path -LiteralPath $file)){
  curl.exe -fsSL --proto '=https' --max-time 300 --retry 2 -o $file https://github.com/temporalio/cli/releases/download/v1.10.2/temporal_cli_1.10.2_windows_amd64.zip
  if($LASTEXITCODE){throw 'CLI download'}
}
if((Get-FileHash -LiteralPath $file).Hash -ne '1e5ae4120b19183bbe5c8ba27a6abf1edf3c8a4b416aac5a4feef08a38beaac5'){throw 'CLI SHA-256'}
tar -xf $file -C $cache temporal.exe
if($LASTEXITCODE){throw 'CLI unpack'}
$profileFile=Join-Path $cache 'seccomp.json'
if(!(Test-Path -LiteralPath $profileFile)){
  curl.exe -fsSL --proto '=https' --retry 2 -o $profileFile https://raw.githubusercontent.com/microsoft/playwright/v1.62.1/utils/docker/seccomp_profile.json
  if($LASTEXITCODE){throw 'Chromium profile download'}
}
if((Get-FileHash -LiteralPath $profileFile).Hash -ne 'cc3e61cabda6bbc1e53e54d27ba4d55a9d3be829b6dd1a596f4a7b31b1cc7849'){throw 'Chromium profile SHA-256'}
& $Python -m pip install --no-cache-dir --disable-pip-version-check --no-compile --only-binary=:all: --target (Join-Path $cache 'packages') -r (Join-Path $PSScriptRoot 'requirements.txt')
if($LASTEXITCODE){throw 'SDK install'}
