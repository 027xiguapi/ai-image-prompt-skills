# 从已解压的本地仓库补齐 references/picotrex/ 缺失的图（不再依赖网络）
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$repo = Join-Path $root 'github\Awesome-Nano-Banana-images-main\Awesome-Nano-Banana-images-main'
$outDir = Join-Path $root 'references\picotrex'
$resize = Join-Path $PSScriptRoot 'resize-webp.mjs'
$cases = Get-Content (Join-Path $root 'out\picotrex-cases.json') -Raw | ConvertFrom-Json
$ok = 0; $miss = 0; $skip = 0
foreach ($case in $cases) {
  $i = 0
  foreach ($img in $case.outputs) {
    $i++
    $m = [regex]::Match($img.src, 'images/(pro_)?case([0-9]+)/')
    if (-not $m.Success) { continue }
    $pro = if ($m.Groups[1].Success) { 'pro-' } else { '' }
    $num = [int]$m.Groups[2].Value
    $name = if ($case.outputs.Count -gt 1) { ('{0}case-{1:D3}-{2}.webp' -f $pro, $num, $i) } else { ('{0}case-{1:D3}.webp' -f $pro, $num) }
    $dest = Join-Path $outDir $name
    if ((Test-Path $dest) -and (Get-Item $dest).Length -gt 8000) { $skip++; continue }
    $src = Join-Path $repo ($img.src -replace '/', '\')
    if (-not (Test-Path $src)) { $miss++; "本地缺 $($img.src)"; continue }
    & node $resize $src $dest 560 70 2>$null | Out-Null
    if ((Test-Path $dest) -and (Get-Item $dest).Length -gt 8000) { $ok++ } else { $miss++; "转换失败 $($img.src)" }
  }
}
$sum = Get-ChildItem $outDir -Filter *.webp -File | Measure-Object Length -Sum
"补齐完成：新增 $ok / 已有 $skip / 失败 $miss，目录共 $($sum.Count) 张 {0:N1} MB" -f ($sum.Sum / 1MB)
Pop-Location
