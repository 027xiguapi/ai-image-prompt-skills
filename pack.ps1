# Package MediaForge into a distributable zip (includes built skill / MCP bundles).
# Usage:  powershell -File .\pack.ps1
#         powershell -File .\pack.ps1 -KeepStage
#
# dist/skill-* and dist/mediaforge-mcp are release artifacts and MUST be included.
# Exclude source-only content: upstream raw images (github/), web build cache (.next),
# stale *.zip files, and the intermediate .skill-bundle dir.
param(
  [switch]$KeepStage
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }

$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$name = "mediaforge-$version"
$stage = Join-Path (Split-Path $root -Parent) "_stage-$name"
$zip = Join-Path $root "dist\$name.zip"

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage | Out-Null
New-Item -ItemType Directory -Path (Join-Path $root 'dist') -Force | Out-Null

# robocopy exit codes 0-7 mean success (1=copied, 3=copied+extra)
$null = robocopy $root (Join-Path $stage $name) /E `
  /XD node_modules .git out .tmp-out _stage* dist\.skill-bundle github .next `
  /XF *.log .DS_Store *.zip `
  /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw "robocopy failed, exit code $LASTEXITCODE" }

if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage $name) -DestinationPath $zip -CompressionLevel Optimal

$entries = ([System.IO.Compression.ZipFile]::OpenRead($zip)).Entries.Count
$sizeMb = [Math]::Round((Get-Item $zip).Length / 1MB, 2)
Write-Host "OK  $zip"
Write-Host "    $entries entries / $sizeMb MB"

if (-not $KeepStage) { Remove-Item $stage -Recurse -Force }
