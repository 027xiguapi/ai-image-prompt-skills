# 参考图库（references/）

这里放 MediaForge 的「类型参考图」：做图之前先看得见每种版式长什么样，再决定用哪个动作编号 + 规格编号。

## 来源与许可

`references/cases/handraw/types/*.webp` 与 `references/cases/handraw/layout-*.webp` 的**图片与版式类型定义来自 [handraw-style](https://github.com/yang0/handraw-style)（作者 yang0）**，通过 jsDelivr 拉取仓库 `master` 分支的 `images/layouts/**`。

按该项目的许可说明：欢迎自由使用、修改和商业化，**保留作者 yang0 与原仓库地址**即可。本目录保留署名，UI 的「图库」页（版式参考部分）也标注了来源；如果你要二次分发，请一并保留这两处署名。

- 上游仓库：https://github.com/yang0/handraw-style
- 上游图鉴：`LAYOUTS.md`（170 种图型：社媒卡 24 / 信息图 38 / 漫画分镜 71 / IP 设计 13 / 电商 24）
- 拉取方式：`https://cdn.jsdelivr.net/gh/yang0/handraw-style@master/images/layouts/<category>/<CODE>.webp`

## 本地结构

```
references/
├─ manifest.json                 类型清单（code / 分类 / 比例 / 说明 / 对应动作与规格）
├─ templates/<category>.json     九类提示词模板（191 条，含构图/光线/配色与正文）
└─ cases/                        图库唯一根目录（版式图鉴与案例样张合并在此）
   ├─ index.json                 案例图库索引（1679 张上游样张，八来源）
   ├─ <source>/<id>.webp         案例缩略图（长边 480，约 42MB）
   └─ handraw/
      ├─ types/<category>-<CODE>.webp   单类型预览图（170 张，上游全量）
      ├─ layout-*.webp                 分类总览拼图（3 张）
      ├─ styles-a001-016.webp          风格编号总览
      └─ colors-sheet-01.webp          单色主题预览
```

## manifest 字段

| 字段 | 说明 |
|---|---|
| `code` | 上游图型编号，如 `SC-001`、`IG-002`、`EC-024` |
| `category` | `social` / `infographic` / `comic` / `ip` / `ecommerce` |
| `title` / `desc` | 类型名与版式说明（提炼自上游 LAYOUTS.md） |
| `aspect` / `specId` | 建议画幅，映射到本项目的规格编号 `SP-01`～`SP-05` |
| `actionId` | 建议动作：`A-001` 文生图，`A-002` 图生图（有参考图时） |
| `file` | 本地图片文件名 |
| `keywords` | 检索用的中文关键词 |

## 接口

`packages/web`（Next.js 全栈工作台）提供两个只读端点，前缀 `/api` 可省略：

- `GET /api/references` → manifest（带来源说明）
- `GET /api/refs/<file>` → 具体预览图（限制在 `references/` 目录内，防目录穿越）

模板库另有一个合并端点 `GET /api/templates`：读 `templates/*.json`，按固定顺序拼成 `{categories, items}`，每条模板带 `thumbs`（同分类最贴近的 2 张案例缩略图链接）。

案例图库有一个端点 `GET /api/cases`：直接返回 `cases/index.json`（1679 张样张的元数据）。

## 案例图库（cases/）

从本机 `github/` 下解压的 8 个公开 prompt 合集抽取的**上游真实样张**，压到长边 480 的 webp，共 1679 张 / 约 42MB，按九个方向归类：

- 版式图鉴（原 `references/handraw/`）已并入本目录的 `cases/handraw/`，与案例样张共用一个图库根；图片地址相应变为 `cases/handraw/types/<file>`；
- 来源：PicoTrex/Awesome-Nano-Banana-images（169）、Anil-matcha/awesome-gpt-image-2（546）、jamez-bondos/awesome-gpt4o-images（100）、EvoLinkAI/awesome-gpt-image-2-API-and-Prompts（1008）、以及 4 个小的 pro/截图仓库；
- 每张都带 `source`、`title`、`prompt` 摘要与 `sourceUrl`，LICENSE 要求署名的在 `index.json.sources` 与详情页保留作者和仓库地址；
- 生成方式：`node .\scripts\scan-case-images.mjs` → `node .\scripts\import-case-images.mjs`（幂等，可反复补漏）；
- 三库在 UI 里合成一个「图库」页：按「类型 → 分类」两级 chip 筛选，模板详情页用 `thumbs` 展示同类样张。细节见 `docs/09-案例图库.md`。

## 模板库（templates/）

`templates/` 下每个文件是一类风格模板（照片改造 / 手绘 / 杂志海报 / 知识图解 / 3D 手办 / 表情动图 / 插画 / 产品图 / 漫画），共 191 条：

- 每条含 `structure`（构图）、`light`（光线）、`palette`（配色）、`template`（可直接改写主体后使用的正文）、`aspect/specId/actionId`；
- 改编自 8 个公开 prompt 合集（MIT / Apache-2.0 / CC BY 4.0 / CC0），**品牌与工作室名已换成风格描述**；每个分类的 `source` 字段保留来源与许可证，详情页与 `docs/08-提示词模板库.md` 同步展示；
- 新增一类：放一个同结构 JSON 即可，服务端与前端不需要改代码。

## 新增 / 全量同步

图不是手工放的，`manifest.json` 也不是手写的——两者都由脚本从上游图鉴生成：

```powershell
pwsh -File .\scripts\fetch-handraw-refs.ps1   # 拉全部 images/layouts/**/*.webp
node .\scripts\build-references.mjs           # 解析图鉴 → 重写 manifest.json
```

- 图默认存成 `<category>-<CODE>.webp`，已存在且 >10KB 时跳过（`-Force` 强制重拉）；
- 下载器必须用 `Invoke-WebRequest`：本机 `curl` 连 jsDelivr 会被 reset，.NET 栈稳定；
- 想调某个类型的比例或动作，改 `scripts/build-references.mjs` 顶部的 `OVERRIDES` 再重跑，不要手改 manifest；
- 前端「图库」页无需改代码，版式按 `category` 分组、按分类顺序 + `code` 排序。

## 后续

视频 / 音频域还没有对应的参考图；它们的类型更偏「镜头运动」和「音色」，等真实 Provider 接上后，计划用同一套 manifest 结构补 `motion` 与 `voice` 两类。
