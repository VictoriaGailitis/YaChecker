$ErrorActionPreference='Stop'
$base=Join-Path $PSScriptRoot '..\.cache\media'
New-Item -ItemType Directory -Path $base -Force | Out-Null
$archive=Join-Path $base 'ffmpeg-9.1.zip'
$digest='b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
if (!(Test-Path -LiteralPath $archive)){
  curl.exe -fLsS --proto '=https' --retry 2 --max-time 600 -o "$archive.part" https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip
  if ($LASTEXITCODE -or (Get-FileHash -LiteralPath "$archive.part").Hash -ne $digest){throw 'Download or SHA-256 failed'}
  Rename-Item -LiteralPath "$archive.part" -NewName 'ffmpeg-9.1.zip'
}
if ((Get-FileHash -LiteralPath $archive).Hash -ne $digest){throw 'Unexpected archive'}
tar -xf $archive -C $base --strip-components=2 ffmpeg-9.1-essentials_build/bin/ffmpeg.exe ffmpeg-9.1-essentials_build/bin/ffprobe.exe
if ($LASTEXITCODE){throw 'FFmpeg extraction failed'}
& (Join-Path $base 'ffprobe.exe') -version | Select-Object -First 1
