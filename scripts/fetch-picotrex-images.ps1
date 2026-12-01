# 下载 PicoTrex 案例输出图的原图到 out/picotrex-raw/（之后由 build-picotrex-images.mjs 压缩入库）
# 用法：pwsh -File .\scripts\fetch-picotrex-images.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  $casesPath = 'out\picotrex-cases.json'
  if (-not (Test-Path $casesPath)) { throw "先跑 node scripts/scan-picotrex.mjs 生成 $casesPath" }
  $cases = Get-Content $casesPath -Raw | ConvertFrom-Json
  $rawDir = Join-Path $root 'out\picotrex-raw'
  New-Item -ItemType Directory -Force -Path $rawDir | Out-Null
  $base = 'https://cdn.jsdelivr.net/gh/PicoTrex/Awesome-Nano-Banana-images@main/'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $ok = 0; $skip = 0; $failed = @()

  foreach ($case in $cases) {
    foreach ($img in $case.outputs) {
      $name = ("case-{0:D3}-{1}" -f [int]$case.no, [IO.Path]::GetFileName($img.src)) -replace '[^\w\.-]', '_'
      $dest = Join-Path $rawDir $name
      if ((Test-Path $dest) -and (Get-Item $dest).Length -gt 10240) { $skip++; continue }
      $done = $false
      for ($try = 1; $try -le 3 -and -not $done; $try++) {
        try {
          Invoke-WebRequest -Uri ($base + $img.src) -OutFile $dest -TimeoutSec 30 -ErrorAction Stop | Out-Null
          if ((Get-Item $dest).Length -gt 10240) { $done = $true; $ok++ } else { Remove-Item $dest -Force }
        } catch { Start-Sleep -Seconds (2 * $try) }
      }
      if (-not $done) { $failed += $img.src }
    }
  }

  $sum = Get-ChildItem $rawDir -File | Measure-Object Length -Sum
  "原图下载：新增 $ok / 跳过 $skip / 失败 $($failed.Count)，共 $($sum.Count) 张 {0:N1} MB，耗时 {1}s" -f ($sum.Sum / 1MB), [int]$sw.Elapsed.TotalSeconds
  if ($failed.Count) { "失败清单："; $failed | ForEach-Object { "  $_" } }
} finally { Pop-Location }
