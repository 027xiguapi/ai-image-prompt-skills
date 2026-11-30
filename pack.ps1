# 打包 MediaForge 为可分发的 zip（排除 node_modules / 构建产物 / 实测输出）
# 用法：  pwsh -File .\pack.ps1            # 生成 dist\mediaforge-<version>.zip
#         pwsh -File .\pack.ps1 -KeepStage  # 保留临时暂存目录便于检查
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

# robocopy 的退出码 0-7 都代表成功（1=有复制，3=有复制+有额外文件）
$null = robocopy $root (Join-Path $stage $name) /E `
  /XD node_modules .git out dist .tmp-out _stage* `
  /XF *.log .DS_Store `
  /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw "robocopy 失败，退出码 $LASTEXITCODE" }

if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage $name) -DestinationPath $zip -CompressionLevel Optimal

$entries = ([System.IO.Compression.ZipFile]::OpenRead($zip)).Entries.Count
$sizeMb = [Math]::Round((Get-Item $zip).Length / 1MB, 2)
Write-Host "OK  $zip"
Write-Host "    $entries 个条目 / $sizeMb MB"

if (-not $KeepStage) { Remove-Item $stage -Recurse -Force }
