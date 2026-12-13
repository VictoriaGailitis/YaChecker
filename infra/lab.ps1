param([string]$Python='python',[switch]$Build)
$ErrorActionPreference='Stop'
$local=Join-Path $PSScriptRoot '.local'
New-Item -ItemType Directory $local -Force | Out-Null
function New-GameCheckSecret { [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N') }
$secret=Join-Path $local 'credentials.json'
if(!(Test-Path -LiteralPath $secret)){
  @{pg=(New-GameCheckSecret);s3=(New-GameCheckSecret);bearer=(New-GameCheckSecret)} | ConvertTo-Json | Set-Content -LiteralPath $secret -Encoding ASCII
}
$v=Get-Content -LiteralPath $secret -Raw|ConvertFrom-Json
$env:PG_PASSWORD=$v.pg
$env:S3_PASSWORD=$v.s3
$env:GAMECHECK_DSN="postgresql://gamecheck:$($v.pg)@127.0.0.1:55432/gamecheck"
$env:GAMECHECK_S3='http://127.0.0.1:59000'
$env:GAMECHECK_BUCKET='gamecheck'
$env:AWS_ACCESS_KEY_ID='gamecheck'
$env:AWS_SECRET_ACCESS_KEY=$v.s3
$env:AWS_DEFAULT_REGION='us-east-1'
$env:GAMECHECK_KEYS=@{demo=$v.bearer}|ConvertTo-Json -Compress
$env:GAMECHECK_ISOLATION='docker'
if($Build){
  docker compose -f (Join-Path $PSScriptRoot 'compose.yaml') up -d --wait
  if($LASTEXITCODE){throw 'Storage startup failed'}
  & $Python -B (Join-Path $PSScriptRoot 'bucket.py')
  if($LASTEXITCODE){throw 'Bucket initialization failed'}
  docker build -f (Join-Path $PSScriptRoot 'worker.Dockerfile') -t gamecheck-worker:local (Join-Path $PSScriptRoot '..')
  if($LASTEXITCODE){throw 'Worker build failed'}
}
