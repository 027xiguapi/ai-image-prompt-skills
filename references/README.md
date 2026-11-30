# 参考图库（references/）

这里放 MediaForge 的「类型参考图」：做图之前先看得见每种版式长什么样，再决定用哪个动作编号 + 规格编号。

## 来源与许可

`references/handraw/types/*.webp` 与 `references/handraw/layout-*.webp` 的**图片与版式类型定义来自 [handraw-style](https://github.com/yang0/handraw-style)（作者 yang0）**，通过 jsDelivr 拉取仓库 `master` 分支的 `images/layouts/**`。

按该项目的许可说明：欢迎自由使用、修改和商业化，**保留作者 yang0 与原仓库地址**即可。本目录保留署名，UI 的「参考图」页也标注了来源；如果你要二次分发，请一并保留这两处署名。

- 上游仓库：https://github.com/yang0/handraw-style
- 上游图鉴：`LAYOUTS.md`（170 种图型：社媒卡 24 / 信息图 38 / 漫画分镜 71 / IP 设计 13 / 电商 24）
- 拉取方式：`https://cdn.jsdelivr.net/gh/yang0/handraw-style@master/images/layouts/<category>/<CODE>.webp`

## 本地结构

```
references/
├─ manifest.json                 类型清单（code / 分类 / 比例 / 说明 / 对应动作与规格）
└─ handraw/
   ├─ types/<category>-<CODE>.webp   单类型预览图（19 张）
   ├─ layout-*.webp                 分类总览拼图（3 张）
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

`service-http` 提供两个只读端点：

- `GET /references` → manifest（带来源说明）
- `GET /refs/<file>` → 具体预览图（限制在 `references/` 目录内，防目录穿越）

## 新增一个类型

1. 从上游取图，命名成 `<category>-<CODE>.webp` 放进 `handraw/types/`；
2. 在 `manifest.json` 的 `types[]` 里补一条（字段照上表）；
3. 前端「参考图」页无需改代码，按 `category` 自动分组、按 `code` 排序。

## 后续

视频 / 音频域还没有对应的参考图；它们的类型更偏「镜头运动」和「音色」，等真实 Provider 接上后，计划用同一套 manifest 结构补 `motion` 与 `voice` 两类。
