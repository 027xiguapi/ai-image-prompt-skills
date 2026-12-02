---
name: article-cover-designer
description: 文章与视频封面设计工作流。提炼核心摘要与受众，按场景锁定画幅（默认公众号 2.35:1 超宽，小红书 3:4，视频封面 16:9 / 9:16），在内核风格库与 36 主题色中实时推荐搭配，经只读编排入口产出封面 payload。触发：文章封面、公众号头条图、视频封面、缩略图、B站/YouTube/短视频封面。
examples_zh:
  - "帮这篇公众号文章做个头条封面，2.35:1"
  - "给这期视频做一张 B 站封面缩略图"
  - "小红书封面，主题是秋天新品奶茶"
---

# 文章与视频封面设计器

把文章或视频字幕收敛为一张高吸睛度封面的编排方案。工作流负责摘要、受众、画幅与配色推荐；编号校验与提示词拼装交给内核只读入口（见 `../_shared/orchestration-contract.md`）。

## 1. 触发与模式判定

- **文章封面模式（默认）**：用户给文章文本、Markdown 或文章路径。默认画幅 `2.35:1` 超宽（兼容 X 文章 5:2）。
- **视频封面模式**：用户明确说「视频封面 / 缩略图 / B站 / YouTube / 短视频封面」，或输入字幕文件（`.srt` / `.vtt` / 含时间轴的逐字稿）。横屏 `16:9`，竖屏 `9:16` 或 `3:4`。
- 仅当用户明确说小红书时，文章封面才切 `3:4`。

## 2. 采集维度

1. **核心摘要**：200 字左右，提炼核心事件 / 观点 / 剧情主线；字幕则提取主题与亮点。
2. **受众**：1–2 句精准目标受众定位。
3. **场景与画幅**：按上节规则锁定；画幅安全区要求写进自定义描述。
4. **风格与配色**：未指定时用 `search` 在全库实时推理推荐一组风格 + 主题色（主色，必要时 + 点缀色），给出具象理由；禁止静态关键词查表。

## 3. 编号编排

- 动作：图片生成类动作（文生图 `A-001`；以入口 `list` 实际编号为准）。
- 风格：`search` 命中的风格编号，多值按内核顺序渲染。
- 主题色：`C-01`~`C-36`，主色在前、点缀色在后。
- 规格：按画幅选对应规格编号；库内无对应规格时，把画幅与安全区要求写进 `customPrompt`，不臆造规格号。

选择表达式示例（编号以入口实际结果为准）：

```text
A-001 <styleId> <colorId> <specId> | <摘要>；<受众>；<画幅与安全区>；<固定条款>
```

## 4. 固定条款（逐字保留，按模式注入）

### 文章封面（中文）

```text
先设计隐喻再出图，主标题明显，小字少或者没有小字。 其他你帮我设计。
```

### 文章封面（English）

```text
Design a visual metaphor first, then generate the image. Ensure the main title is bold and prominent, with few or no small text. Pick the rest of the design for me.
```

### 视频封面（中文，视频模式必带）

```text
视频封面设计，网感强，吸引人眼球。先设计隐喻再出图，主标题明显，小字少或者没有小字。 其他你帮我设计。
```

### 视频封面（English，视频模式必带）

```text
Video cover design, high clickability and viral internet appeal, visually captivating and eye-catching. Design a visual metaphor first, then generate the image. Ensure the main title is bold and prominent, with few or no small text. Pick the rest of the design for me.
```

## 5. 构图与安全区约束

- `2.35:1` 超宽：视觉隐喻核心与主标题大字收拢在中央水平安全带内，上下各留至少 12% 呼吸感，严禁贴边，防止信息流裁切。
- 竖版 `3:4`：避免使用更高的 `2:3` / `9:16` 长图，防止上下截断。
- 图内文案必须扎根具体业务与主题，不写「新中式 / 东方 / 国潮 / 慢生活」等空洞风格标签。

## 6. 交付

- 先给推荐组合（风格编号 + 名称、主题色编号 + 名称、理由），再调用入口产出 payload。
- 原样转述入口的 `positive / negative / params / meta`；`ok:false` 时把 `errors` 原样返回。
- 出图执行交给宿主媒体工具，工作流不直接发请求。

## 7. 留桩

- 固定尺寸引擎的居中后处理裁剪（2.35:1 裁切脚本）本轮不实现，仅在自定义描述里声明安全区构图。
- 字幕文件解析、自动回填排版属后续 Node/ESM 脚本，本轮只做文本级摘要。
