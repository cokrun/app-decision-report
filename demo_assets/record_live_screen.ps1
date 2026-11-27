# demo_assets/record_live_screen.ps1
<#
.SYNOPSIS
  Records the primary Windows display directly into demo_assets/raw_capture.mp4
  for the exact duration of demo_assets/scene_timings.json (~3m 38s) with live
  scene cue prompts, extracts 5 1500x1000 gallery screenshots, and merges the
  final YouTube MP4 via merge_final_video.ps1.
#>

$ErrorActionPreference = "Stop"

$DemoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RawVideo = Join-Path $DemoDir "raw_capture.mp4"
$TimingsJson = Join-Path $DemoDir "scene_timings.json"
$GalleryDir = Join-Path $DemoDir "gallery"
$MergeScript = Join-Path $DemoDir "merge_final_video.ps1"

if (-not (Test-Path -LiteralPath $TimingsJson)) {
  Write-Error "[FAIL_LOUD] Missing $TimingsJson. Run demo_assets/generate_voiceover.py first."
  exit 1
}

$Timings = Get-Content -LiteralPath $TimingsJson -Raw | ConvertFrom-Json
$TotalSec = [math]::Ceiling([double]$Timings.totalDurationMs / 1000.0)

New-Item -ItemType Directory -Force -Path $GalleryDir | Out-Null

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host " APP DECISION REPORT — LIVE SCREEN CAPTURE (RAW_CAPTURE.MP4)" -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "Keep your logged-in Chrome window maximized on your main monitor."
Write-Host "Recording starts in 5 seconds for $TotalSec seconds..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

if (Test-Path -LiteralPath $RawVideo) {
  Remove-Item -LiteralPath $RawVideo -Force
}

$VfFilter = "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#091E42,format=yuv420p"
$FfmpegArgs = @(
  "-y",
  "-f", "gdigrab",
  "-framerate", "30",
  "-draw_mouse", "1",
  "-t", "$TotalSec",
  "-i", "desktop",
  "-vf", $VfFilter,
  "-c:v", "libx264",
  "-preset", "ultrafast",
  "-crf", "18",
  $RawVideo
)

$FfmpegProcess = Start-Process -FilePath "ffmpeg" -ArgumentList $FfmpegArgs -NoNewWindow -PassThru

foreach ($Scene in $Timings.scenes) {
  $DurSec = [math]::Round([double]$Scene.durationMs / 1000.0, 1)
  Write-Host ""
  Write-Host ">>> NOW RECORDING $($Scene.title) ($DurSec s) <<<" -ForegroundColor Green
  Start-Sleep -Milliseconds ([int]$Scene.durationMs)
}

$FfmpegProcess.WaitForExit()

if (-not (Test-Path -LiteralPath $RawVideo)) {
  Write-Error "[FAIL_LOUD] raw_capture.mp4 was not created."
  exit 1
}

Write-Host "[GALLERY] Extracting 5 Devpost 1500x1000 (3:2) screenshots from raw_capture.mp4..." -ForegroundColor Cyan
$GalleryTimestamps = @(
  @{ Time = "00:00:12"; Name = "01_jira_confluence_context.png" },
  @{ Time = "00:01:05"; Name = "02_blocked_verdict_scorecard.png" },
  @{ Time = "00:01:45"; Name = "03_contradictions_advisory_remediation.png" },
  @{ Time = "00:02:35"; Name = "04_custom_builder_history_rovo.png" },
  @{ Time = "00:03:15"; Name = "05_shift_left_mcp_skill.png" }
)

$Scale3x2 = "scale=1500:1000:force_original_aspect_ratio=decrease,pad=1500:1000:(ow-iw)/2:(oh-ih)/2:color=#091E42"
foreach ($Shot in $GalleryTimestamps) {
  $OutPng = Join-Path $GalleryDir $Shot.Name
  & ffmpeg -y -ss $Shot.Time -i $RawVideo -frames:v 1 -vf $Scale3x2 $OutPng 2>$null
  Write-Host "  Saved: demo_assets/gallery/$($Shot.Name)"
}

Write-Host "[MERGE] Running merge_final_video.ps1..." -ForegroundColor Cyan
& pwsh -File $MergeScript
