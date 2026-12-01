# 下载 PicoTrex 案例输出图，压成长边 560 的 webp 存进 references/picotrex/，原图不落地
# 用法：pwsh -File .\scripts\import-picotrex-images.ps1   （可用 PICO_FROM / PICO_TO 按案例序号分片）
# 命名：images/case12/output.jpg -> case-012.webp；多图 case-012-1.webp / case-012-2.webp
#       images/pro_case12/output.jpg -> pro-case-012.webp
$From = if ($env:PICO_FROM) { [int]$env:PICO_FROM } else { 1 }
$To = if ($env:PICO_TO) { [int]$env:PICO_TO } else { 9999 }
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$tmp = Join-Path $root ('out\.tmp-pico-' + $From + '.bin')
try {
  $casesPath = 'out\picotrex-cases.json'
  if (-not (Test-Path $casesPath)) { throw "先跑 node scripts/scan-picotrex.mjs" }
  $cases = Get-Content $casesPath -Raw | ConvertFrom-Json
  $outDir = Join-Path $root 'references\picotrex'
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null
  # 走 gh-proxy 中转，jsDelivr 在本机 TLS 握手不稳定
  $r = 'https://raw.githubusercontent.com/PicoTrex/Awesome-Nano-Banana-images/main/'
  $bases = @(
    ('https://gh-proxy.com/' + $r),
    ('https://ghproxy.net/' + $r),
    ('https://gh-proxy.com/' + $r),
    ('https://ghproxy.net/' + $r)
  )
  $resize = Join-Path $PSScriptRoot 'resize-webp.mjs'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $total = 169
  $ok = 0; $skip = 0; $failed = @()
  $n = 0
  for ($ci = 0; $ci -lt $cases.Count; $ci++) {
    $case = $cases[$ci]
    $idx = $ci + 1
    if ($idx -lt $From -or $idx -gt $To) { continue }
    $i = 0
    foreach ($img in $case.outputs) {
      $n++
      $i++
      $m = [regex]::Match($img.src, 'images/(pro_)?case([0-9]+)/')
      if (-not $m.Success) { $failed += "未识别路径: $($img.src)"; continue }
      $pro = if ($m.Groups[1].Success) { 'pro-' } else { '' }
      $num = [int]$m.Groups[2].Value
      $name = if ($case.outputs.Count -gt 1) { ('{0}case-{1:D3}-{2}.webp' -f $pro, $num, $i) } else { ('{0}case-{1:D3}.webp' -f $pro, $num) }
      $dest = Join-Path $outDir $name
      if ((Test-Path $dest) -and (Get-Item $dest).Length -gt 8000) { $skip++; continue }
      $done = $false
      for ($try = 1; $try -le 2 -and -not $done; $try++) {
        try {
          & curl.exe -sS -f -L --max-time 240 -o $tmp ($bases[($try - 1) % $bases.Count] + $img.src)
          if ($LASTEXITCODE -ne 0) { throw "curl $LASTEXITCODE" }
          & node $resize $tmp $dest 560 70 2>$null | Out-Null
          if ($LASTEXITCODE -eq 0 -and (Test-Path $dest) -and (Get-Item $dest).Length -gt 8000) { $done = $true; $ok++ }
        } catch { Start-Sleep -Seconds 2 }
      }
      Remove-Item $tmp -Force -ErrorAction SilentlyContinue
      if (-not $done) { $failed += "case $($case.no): $($img.src)"; "  失败 $($img.src)" }
      if ($n % 10 -eq 0) { "  … 处理 $n 张，已 {0}s" -f [int]$sw.Elapsed.TotalSeconds }
    }
  }
  $sum = Get-ChildItem $outDir -Filter *.webp -File | Measure-Object Length -Sum
  "导入完成：新增 $ok / 跳过 $skip / 失败 $($failed.Count)，目录共 $($sum.Count) 张 {0:N1} MB，耗时 {1}s" -f ($sum.Sum / 1MB), [int]$sw.Elapsed.TotalSeconds
  if ($failed.Count) { "失败清单："; $failed | ForEach-Object { "  $_" } }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  Pop-Location
}
