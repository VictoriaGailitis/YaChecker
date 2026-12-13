$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$lines=Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $PSScriptRoot 'film-voice.json')|ConvertFrom-Json
$dir=(New-Item -ItemType Directory -Force -Path '.test-data/film').FullName
$speaker=New-Object System.Speech.Synthesis.SpeechSynthesizer
$ru=$speaker.GetInstalledVoices()|Where-Object {$_.VoiceInfo.Culture.Name -eq 'ru-RU'}|Select-Object -First 1
if(!$ru){throw 'Russian Windows voice required'}
$speaker.SelectVoice($ru.VoiceInfo.Name)
$speaker.Rate=3
try {
 for ($i=1;$i -le $lines.Count;$i++){
  $speaker.SetOutputToWaveFile((Join-Path $dir "voice-$i.wav"))
  $speaker.Speak($lines[$i-1][1])
  $speaker.SetOutputToNull()
 }
}finally{$speaker.Dispose()}
Get-ChildItem -LiteralPath $dir -Filter 'voice-*.wav' |Measure-Object Length -Sum
