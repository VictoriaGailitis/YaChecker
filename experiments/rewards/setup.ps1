param([Parameter(Mandatory)][string]$Cache, [string]$Python='python', [switch]$Vision)
$ErrorActionPreference='Stop'
$dir=(New-Item -ItemType Directory -Path $Cache -Force).FullName
$repo='https://huggingface.co/t-tech/T-Decision-1-0.8B-GGUF/resolve/03bbed48a65b0df9afcba4e767935ca888fa46e3'
function Get-VerifiedGameCheckAsset([string]$url,[string]$file,[string]$digest){
$path=Join-Path $dir $file
if (!(Test-Path -LiteralPath $path)){curl.exe -fsSL -C - --retry 2 --max-time 1200 --proto '=https' -o "$path.part" "$url";if($LASTEXITCODE){throw 'Download failed'};if((Get-FileHash -LiteralPath "$path.part").Hash -ne $digest){throw 'Bad digest'};Rename-Item -LiteralPath "$path.part" -NewName (Split-Path $file -Leaf)}
if((Get-FileHash -LiteralPath $path).Hash -ne $digest){throw 'Bad digest'};Write-Output "$file verified"}
New-Item -ItemType Directory -Path (Join-Path $dir 'tokenizer'),(Join-Path $dir 'src') -Force | Out-Null
Get-VerifiedGameCheckAsset "$repo/tokenizer/chat_template.jinja" 'tokenizer/chat_template.jinja' '273d8e0e683b885071fb17e08d71e5f2a5ddfb5309756181681de4f5a1822d80'
Get-VerifiedGameCheckAsset "$repo/tokenizer/config.json" 'tokenizer/config.json' '2ef3125d6dd27a2f74e6ae5ebd40123e0a9c339b623c30812c2907668ff720de'
Get-VerifiedGameCheckAsset "$repo/tokenizer/new256-profile.json" 'tokenizer/new256-profile.json' 'e23913c68f12851884d70b9f30b4fdaa2699b2cd57c6139a5e35d3a687c960f6'
Get-VerifiedGameCheckAsset "$repo/tokenizer/preprocessor_config.json" 'tokenizer/preprocessor_config.json' '27225450ac9c6529872ee1924fcb0962ff5634834f817040f444118116f4e516'
Get-VerifiedGameCheckAsset "$repo/tokenizer/tokenizer_config.json" 'tokenizer/tokenizer_config.json' '49e2b6e395f959f077f1e992b338919c0d4a9732fc6e613995e06557f843500c'
Get-VerifiedGameCheckAsset "$repo/tokenizer/tokenizer.json" 'tokenizer/tokenizer.json' '5f9e4d4901a92b997e463c1f46055088b6cca5ca61a6522d1b9f64c4bb81cb42'
Get-VerifiedGameCheckAsset "$repo/tokenizer/video_preprocessor_config.json" 'tokenizer/video_preprocessor_config.json' '7768af27c1fafa9cc9011c1dc20067e03f8915e03b63504550e11d5066986d13'
Get-VerifiedGameCheckAsset "$repo/src/tdecision_adapter.py" 'src/tdecision_adapter.py' '012114fc738decb68edfb3ec072d3a7691c74ec41108c75e5306982dfa65328e'
Get-VerifiedGameCheckAsset 'https://github.com/ggml-org/llama.cpp/releases/download/b12701/llama-b12701-bin-win-cpu-x64.zip' 'llama.zip' '31c3fb3aa6a8fa6e67427c96006294a5f23310042034c741977021238969a353'
if (!(Test-Path (Join-Path $dir 'bin'))) {
    Expand-Archive -LiteralPath (Join-Path $dir 'llama.zip') -DestinationPath (Join-Path $dir 'bin')
}
Get-VerifiedGameCheckAsset "$repo/T-Decision-1-0.8B-Q4_K_M.gguf" 'T-Decision-1-0.8B-Q4_K_M.gguf' '728c15b52446c314fa93dd1af28d94ad6aefd163499afaf0749be8d7111f0e49'
if ($Vision) {
    Get-VerifiedGameCheckAsset "$repo/mmproj-BF16.gguf" 'mmproj-BF16.gguf' '27dfa158ee0c5405c1458d6a951f8aca994e08a4c975a09f350a4fc64e198284'
}
& $Python -m pip install --disable-pip-version-check --no-cache-dir --only-binary=:all: --no-compile --target (Join-Path $dir 'packages') -r (Join-Path $PSScriptRoot 'requirements.txt')
if ($LASTEXITCODE) {throw 'Dependency installation failed'}
