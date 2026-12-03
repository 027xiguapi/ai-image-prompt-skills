---
name: layered-deliver
description: 把设计稿或图片编辑结果导出为可继续编辑的分层交付包（PSD / 命名图层 SVG / PNG / manifest / zip），并做合成校验。用户要求分层交付、给客户源文件、独立编辑某一层时使用。
examples_zh:
  - "把这张海报导出成可编辑的 PSD"
  - "给我一份能继续改的分层交付包"
  - "检查一下图层合成和原图是否一致"
---

# 分层交付（Layered Delivery）

不是"再导一张 PNG"，而是交付**源文件**：分层 PSD、命名图层 SVG、可回放历史、自检证明和版本清单。

## 1. 前置条件

1. 已有一份 `LayerDoc`（设计稿的结构化图层文档），或能从浏览器编辑器导出。
2. 每个可见图层有对应的透明底 PNG（`<layerId>.png`）；文字层如果没有 PNG，会退回 SVG `<text>`，但 PSD 里会缺这一层。
3. 单张扁平图**不能**直接拆分交付。必须先确认是否走分割 / 手工标注，并在 `meta.fidelity` 标成 `inferred`；不要声称它是精确分层。
4. Fabric 的组目前按整组一层交付（Phase 1）。需要子层独立编辑时，先在编辑器里解组再交付。
5. 目标目录必须是新目录；已存在且有文件时默认拒绝，`--force` 才覆盖。版本号用 `v1`、日期或时间戳。

## 2. 命令

```powershell
node "<本 Skill 目录>/scripts/deliver.mjs" `
  --doc "<LayerDoc.json>" `
  --layers "<逐层 PNG 目录>" `
  --flat "<整图预览.png>" `
  --out "<目标目录>/款名-版本" `
  --formats "psd,svg,png,json" `
  --version "v1"
```

- `--layers` 里的文件按 `<layerId>.png`、`00-层名.png`、`层名.png` 依次匹配。
- `--flat` 可选；没有时用分层合成图作为 preview。
- `--out` 必须是非空目录之外的新目录；已存在且有文件时默认拒绝，加 `--force` 才覆盖。
- 仓库内直接运行走本地导出；安装到仓库外时用 `--api http://127.0.0.1:3000` 调用运行中的工作台，或设置 `MILKTEA_REPO=<仓库根>`。

## 3. 交付物

```
<name>-<version>/
  <name>-<version>.psd      # 分层 PSD（组 + 像素层）
  <name>-<version>.svg      # 命名图层 SVG（inkscape:label）
  <name>-<version>-preview.png
  source.mfdesign.json      # 可再编辑 LayerDoc
  history.json              # 编辑历史
  preview.png               # 合成预览
  proof.png                 # 差异图（校验失败时看这里）
  manifest.json             # 尺寸/图层/字体/校验/哈希
  <name>-<version>.zip      # 整个交付包
```

## 4. 验收（脚本自动做，失败即拒绝交付）

1. **合成校验**：逐层 PNG 按 bounds 合成，和 `--flat` 逐像素比对；白底/黑底各比一次，平均差和超差像素比例双阈值。
2. **PSD 回读**：重新打开 PSD，核对图层数、层名、层序、画布尺寸。
3. **SVG 结构**：每个可见图层必须有 `id` 和 `inkscape:label`。
4. **缺层拒绝**：可见层没有 PNG、画布尺寸不一致、PSD 回读层数不符，都会让命令非零退出。

## 5. 人工复核

1. PSD 在 Photoshop 里打开，逐层开关，确认主体/背景/文字/效果没有错位。
2. SVG 在 Inkscape / Figma 里打开，确认图层名可读、裁切边缘正确。
3. 看 `manifest.json` 的 `checks` 是否全为 `pass`；`proof.png` 应只有边缘抗锯齿的零星差异。
4. 字体未嵌入时，在 manifest 的 `fonts` 里标 `embedded:false`，交付时提醒接收方安装字体或改用 SVG 文字轮廓。

## 6. 禁止事项

- 不要用一张合成图反推"精确分层"。
- 不要覆盖上一版交付物；用新版本名。
- 不要在 PSD 回读失败时仍然宣称交付成功。
- 不要把滤镜/混合模式在 Node 端重画一遍再声称和浏览器一致；浏览器渲染层图才是源。
