# 从 handraw-style 拉取全部图型预览图到 references/cases/handraw/types/
# 须先有一份图鉴文档（默认 out/handraw-LAYOUTS.md），从中解析出 images/layouts/**/*.webp
# 用法：pwsh -File .\scripts\fetch-handraw-refs.ps1 [-List out\handraw-LAYOUTS.md] [-Force]
param(
  [string]$List = "out\handraw-LAYOUTS.md",
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  if (-not (Test-Path $List)) { throw "找不到图鉴文档：$List（可先 curl 拉 https://cdn.jsdelivr.net/gh/yang0/handraw-style@master/LAYOUTS.md）" }
  $text = Get-Content $List -Raw
  $refs = [regex]::Matches($text, 'images/layouts/[^)\s"'']+\.webp') | ForEach-Object { $_.Value } | Sort-Object -Unique
  "图鉴共 $($refs.Count) 个预览图引用"

  $outDir = Join-Path $root 'references\cases\handraw\types'
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null
  $base = 'https://cdn.jsdelivr.net/gh/yang0/handraw-style@master/'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $ok = 0; $skip = 0; $failed = @()

  foreach ($p in $refs) {
    $name = $p -replace '^images/layouts/', '' -replace '/', '-'
    $dest = Join-Path $outDir $name
    if ((-not $Force) -and (Test-Path $dest) -and (Get-Item $dest).Length -gt 10240) { $skip++; continue }
    $done = $false
    for ($try = 1; $try -le 3 -and -not $done; $try++) {
      try {
        Invoke-WebRequest -Uri ($base + $p) -OutFile $dest -TimeoutSec 25 -ErrorAction Stop | Out-Null
        if ((Get-Item $dest).Length -gt 10240) { $done = $true; $ok++ } else { Remove-Item $dest -Force }
      } catch {
        Start-Sleep -Seconds (2 * $try)
      }
    }
    if (-not $done) { $failed += $p }
  }

  $total = Get-ChildItem $outDir -Filter *.webp | Measure-Object Length -Sum
  "完成：新增 $ok / 跳过 $skip / 失败 $($failed.Count)，共 {0} 张 {1:N1} MB，耗时 {2}s" -f $total.Count, ($total.Sum / 1MB), [int]$sw.Elapsed.TotalSeconds
  if ($failed.Count) { "失败清单："; $failed | ForEach-Object { "  $_" } }
} finally { Pop-Location }
