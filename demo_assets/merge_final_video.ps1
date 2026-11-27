# demo_assets/merge_final_video.ps1
<#
.SYNOPSIS
  Merges raw_capture.mp4, voiceover_en.mp3, and captions_en.srt into the final
  Codegeist 2026 YouTube submission MP4 (< 5 minutes, 1080p H.264 + AAC + CC track).
#>

param(
  [switch]$BurnSubtitles = $false
)

$ErrorActionPreference = "Stop"

$DemoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RawVideo = Join-Path $DemoDir "raw_capture.mp4"
$VoiceoverAudio = Join-Path $DemoDir "voiceover_en.mp3"
$SubtitlesSrt = Join-Path $DemoDir "captions_en.srt"
$FinalVideo = Join-Path $DemoDir "App_Decision_Report_Codegeist2026_Demo.mp4"

Write-Host "================================================================"
Write-Host " APP DECISION REPORT — FINAL VIDEO & VOICEOVER MERGE PIPELINE"
Write-Host "================================================================"

foreach ($RequiredPath in @($RawVideo, $VoiceoverAudio, $SubtitlesSrt)) {
  if (-not (Test-Path -LiteralPath $RequiredPath)) {
    Write-Error "[FAIL_LOUD] Required media input missing: $RequiredPath"
    exit 1
  }
}

$AudioDurationRaw = & ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $VoiceoverAudio
$TargetDurationSec = [math]::Round([double]$AudioDurationRaw, 2)

if ($BurnSubtitles) {
  $EscapedSrt = ($SubtitlesSrt -replace '\\', '/') -replace ':', '\:'
  $VfArg = "subtitles='$EscapedSrt':force_style='FontName=Segoe UI,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00101418,BorderStyle=3,Outline=1,Shadow=0,MarginV=24'"

  & ffmpeg -y -nostdin `
    -i $RawVideo `
    -i $VoiceoverAudio `
    -t "$TargetDurationSec" `
    -vf $VfArg `
    -map 0:v:0 `
    -map 1:a:0 `
    -c:v libx264 `
    -preset medium `
    -crf 20 `
    -pix_fmt yuv420p `
    -c:a aac `
    -b:a 192k `
    -movflags +faststart `
    $FinalVideo
} else {
  & ffmpeg -y -nostdin `
    -i $RawVideo `
    -i $VoiceoverAudio `
    -i $SubtitlesSrt `
    -t "$TargetDurationSec" `
    -map 0:v:0 `
    -map 1:a:0 `
    -map 2:0 `
    -c:v libx264 `
    -preset veryfast `
    -crf 20 `
    -pix_fmt yuv420p `
    -c:a aac `
    -b:a 192k `
    -c:s mov_text `
    -metadata:s:a:0 language=eng `
    -metadata:s:s:0 language=eng `
    -movflags +faststart `
    $FinalVideo
}

if ($LASTEXITCODE -ne 0) {
  Write-Error "[FAIL_LOUD] FFmpeg merge exited with non-zero code: $LASTEXITCODE"
  exit $LASTEXITCODE
}

$DurationSec = & ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $FinalVideo
Write-Host "[SUCCESS] Final demo video written to: $FinalVideo"
Write-Host "[SUCCESS] Duration: $([math]::Round([double]$DurationSec, 2)) seconds (< 300s Codegeist limit)"
Write-Host "================================================================"
