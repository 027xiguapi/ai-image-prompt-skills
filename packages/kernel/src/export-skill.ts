/**
 * SKILL 包导出（按领域各导一份）。
 *
 * 产物是纯 Markdown + 静态画廊，不含可执行代码：
 * 支持 SKILL.md 契约的宿主直接加载；不支持的平台丢知识库降级使用。
 */
import { mkdirSync, copyFileSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Catalog, Domain, SpecItem } from "./types.ts";
import type { DomainModule } from "./domain.ts";

const DOMAIN_LABEL: Record<Domain, string> = { image: "图片", video: "视频", audio: "音频" };
const DOMAIN_TASK: Record<Domain, string> = {
  image: "图片生成、图生图二创、局部重绘、抠图、线稿、超分、裁切调色，或把照片做成头像 / 封面 / 表情包",
  video: "文生视频、图生视频、首尾帧、风格化重绘、时长延展、局部擦除、转码、白板讲解片，或让静态图片动起来",
  audio: "文字转语音、声音克隆、音乐生成、配音、人声分离、降噪，或念一段文字 / 做旁白",
};

function table(headers: string[], rows: string[][]): string {
  const head = `| ${headers.join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  return [head, sep, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
}

function specLine(_catalog: Catalog, spec: SpecItem): string {
  const parts: string[] = [];
  if (spec.width) parts.push(`${spec.width}×${spec.height}`);
  if (spec.ratio) parts.push(spec.ratio);
  if (spec.durationSec) parts.push(`${spec.durationSec}s`);
  if (spec.fps) parts.push(`${spec.fps}fps`);
  if (spec.sampleRate) parts.push(`${spec.sampleRate}Hz`);
  if (spec.channels) parts.push(`${spec.channels}ch`);
  if (spec.format) parts.push(spec.format);
  return parts.join(" · ") || "-";
}

const DOMAIN_EXAMPLE: Record<Domain, { combo: string; extra: string }> = {
  image: { combo: "B-01 | 手里握着奶茶", extra: "--ref https://example.com/me.jpg" },
  video: { combo: "VB-02 | 镜头慢慢推近", extra: "--first ./frame.png" },
  audio: { combo: "AB-01 | 今天上新了三款奶茶", extra: "" },
};

/**
 * 用户话术：每个动作配一句「照着说就能命中」的原话。
 * 宿主技能面板里看不到编号也没关系，用户照着这句说就能走对分支。
 * 按动作编号取，catalog 里没有的编号不会出现在表里。
 */
const ACTION_SAYING: Record<string, string> = {
  "A-001": "画一张 3:4 竖版海报：秋天的奶茶店，暖光，留白多一点",
  "A-002": "把这张自拍改成治愈绘本风，保留我的五官",
  "A-003": "把这张图里右边的路人换掉，其他别动",
  "A-004": "把这张图的人物抠出来，要透明底",
  "A-005": "这张转成干净线稿，我拿它去上色",
  "A-006": "这张放大到 2 倍，别改画面内容",
  "A-007": "裁成 1:1，再调亮一点、对比强一点",
  "A-008": "压到 200KB 以内，别看出糊",
  "A-009": "改成 1080×1440，要铺满不留白",
  "A-010": "转成 WebP，尽量保画质",
  "A-011": "把图里的字识别出来，给我纯文本",
  "VA-001": "生成一段 5 秒视频：雨夜霓虹街，镜头慢慢推近",
  "VA-002": "让这张图动起来，人物轻轻呼吸、头发飘",
  "VA-003": "这两张图做首尾帧，中间自然过渡",
  "VA-004": "把这段视频重绘成水墨风",
  "VA-005": "把这段视频往后延长 3 秒",
  "VA-006": "把视频里左边那个人擦掉",
  "VA-007": "转成 1080p、H.264，别改内容",
  "VA-008": "按帧拆这段镜头，逐段生成再拼回去",
  "VA-009": "这份讲解稿做成竖屏白板视频，带配音和字幕",
  "AU-001": "把这段文字用温柔女声读出来",
  "AU-002": "用这段录音克隆音色，再读一段新文案",
  "AU-003": "生成 30 秒电子风背景音乐",
  "AU-004": "按这段视频的节奏配一版新口播",
  "AU-005": "把这首歌的人声和伴奏分开",
  "AU-006": "这段录音降噪，去掉底噪和回声",
  "AU-007": "把这段参考录音清理干净，我要用来克隆",
  "AU-008": "这段配音变速不变调，停顿重排一下",
  "AU-009": "给人声加一点空谷回响",
};

/** 技能面板里的示例问题：用户点一下就知道该说什么 */
const DOMAIN_EXAMPLES: Record<Domain, string[]> = {
  image: [
    "把这张自拍做成治愈绘本风的方头像",
    "画一张秋天奶茶海报，竖版 3:4",
    "把这张图里的路人去掉",
    "这批图统一压到 200KB 以内",
  ],
  video: [
    "让这张图动起来，做 5 秒竖屏短视频",
    "这份讲解稿做成白板视频，带配音和字幕",
    "把这段视频重绘成水墨风",
  ],
  audio: [
    "把这段文案用温柔女声读出来",
    "生成 30 秒电子风背景音乐",
    "把这段录音降噪，我要用来做旁白",
  ],
};

/** 只有带本机出片动作的域（目前是视频域）才追加这一节 */
function localVideoBlock(actions: Array<{ id: string; runtime: string[] }>): string {
  if (!actions.some((a) => a.runtime.includes("local-video"))) return "";
  return `
## 白板讲解片（本机出片，零生图成本）

\`VA-009\` 走本机执行器 \`local-video\`：画面由代码逐笔画出，配音逐句合成，字幕压进画面，ffmpeg 出 mp4。
不调生图模型、不按次计费；改一页只重渲那一页。

### 四种画面模式（用参数编号选，不要自己发明）

| 模式 | 参数编号 | 长什么样 | 什么时候用 |
| --- | --- | --- | --- |
| 逐笔单场景 | \`VP-09\` | 一张画布从上往下落墨，已画内容保留 | 默认，讲解 / 科普 / 白板 |
| 双语义岛 | \`VP-10\` | 先画左、讲完再画右，左边保留 | 要点型、两组概念对照 |
| 多幕故事 | \`VP-12\` | 每页从空白纸重新起笔，页头标幕号 | 人物、事件、叙事 |
| 程序动画 | \`VP-11\` | 卡片 / 箭头 / 精确文字各自滑入，不手抖 | 流程、关系、产品结构 |

另有 \`VP-06\` 讲解配音、\`VP-08\` 静音速出（先看构图）。
预设包：\`VB-04\` 竖屏白板、\`VB-05\` 横屏科普、\`VB-06\` 程序动画、\`VB-07\` 双语义岛。

### 分镜稿（唯一的事实来源）

一页一段，\`## 标题｜版式\` 开头，\`>\` 是这一页的口播：

\`\`\`md
---
title: 勾股定理：一眼看懂
style: VS-010
voice: zh-CN-XiaoxiaoNeural
---

## 开场｜title
> 三秒钟，说出一个你背过、却从来没真正看懂的公式。

## 三条边｜point
> 先画一个直角三角形。
- 两条直角边：a 和 b
- 一条斜边：c，永远最长

## 结论｜formula
> 于是就有了那个熟悉的式子。
formula: a² + b² = c²
\`\`\`

版式取值：\`title\` / \`point\` / \`formula\` / \`steps\` / \`compare\` / \`islands\` / \`quote\` / \`end\`。
页内还可写 \`camera:\`（\`static\` / \`push\` / \`pull\` / \`pan-left\` / \`pan-right\`）与
\`transition:\`（\`cut\` / \`fade\` / \`wipe\` / \`slide\` / \`zoom\`），写在 frontmatter 就是全片默认。
完整语法见 \`references/whiteboard-video.md\`。

### 出片命令（在仓库里跑）

\`\`\`bash
node packages/gateway/src/cli.ts lint ./storyboard.md                                  # 先体检：字数 / 条目 / 版式节奏
node packages/gateway/src/cli.ts run "VB-04" --script ./storyboard.md --out out/lesson
node packages/gateway/src/cli.ts run "VB-06" --script ./storyboard.md --out out/lesson   # 程序动画
node packages/gateway/src/cli.ts run "VB-04" --script ./storyboard.md --mode islands    # 临时换模式
node packages/gateway/src/cli.ts run "VB-04" --script ./storyboard.md --transition cut  # 全硬切
\`\`\`

产物：\`<标题>.mp4\` + \`字幕.srt\` + \`plan.json\`（每页起止、镜头转场、配音后端、体检结果）+ \`poster.jpg\`。

### 五条纪律

1. **先体检再渲染**。\`lint\` 报 \`LONG_NARRATION\` / \`TOO_MANY_BULLETS\` / \`MONOTONE_PAGES\` 先改稿，渲完再返工最贵。
2. **先写分镜再渲染**。没有分镜稿不要开工；一页 2～3 句，全片 ≤ 12 页。
3. **先出静音粗片**（\`VP-08\`）看构图，再配音出正式版。
4. 配音后端按 \`edge-tts\` → \`MEDIAFORGE_TTS_URL\` → 静音 依次降级，**降级了要告诉用户**，不要声称配好了音。
5. 分镜里的口播就是字幕，改文案要改分镜，不要事后改 srt。
`;
}

function skillMd(catalog: Catalog, module: DomainModule, options: { version: string; hasBin: boolean }): string {
  const label = DOMAIN_LABEL[catalog.domain];
  const actions = [...catalog.actions.values()];
  const styles = [...catalog.styles.values()];
  // 摘要表最多列 4 条预设包：三域原本各 3 条，音频补到 4 条后仍能全部露出
  const bundles = [...catalog.bundles.values()].slice(0, 4);

  const styleHead = catalog.domain === "audio" ? "音色" : "风格";
  const menuCmd = options.hasBin
    ? '```bash\nnode "<本 skill 目录>/bin/compose.mjs" search "<用户原话>" --limit 5\n```'
    : "宿主不能跑命令时，按下面的动作表与预设包手动组 3 条候选，并注明「没经过校验」。";

  return `---
name: mediaforge-${catalog.domain}
description: ${label}结构化编排。用户要做${DOMAIN_TASK[catalog.domain]}时使用；按编号组合输出通过校验的模型请求体，而不是自由发挥写提示词。
version: ${options.version}
examples_zh:
${DOMAIN_EXAMPLES[catalog.domain].map((e) => `  - "${e}"`).join("\n")}
---

# MediaForge ${label}编排 Skill

## 核心原则

1. **不自己写提示词**。先选编号，再由框架按固定顺序渲染。
2. **编号必须存在且组合合法**。校验由包内入口完成，不存在的编号会被拒绝，不会静默丢弃。
3. **输出结构化结果**（语义指令 + 模型请求体），不是一段散文。
4. **执行不是你的职责**。只产出编排结果，发请求交给宿主的媒体工具。

## 开口就这么说（用户话术 → 编号）

用户不用记编号，也不用先学语法。下面每句都是完整可用的原话，照着说就能走到对应动作：

${table(
  ["你想做什么", "直接说这句", "走哪个动作"],
  actions
    .filter((a) => ACTION_SAYING[a.id])
    .map((a) => [a.name, ACTION_SAYING[a.id], `${a.id}`]),
)}

用户说了别的说法、但语义对得上，同样按上表选号；对不上就走下一节的候选菜单。

## 用户说不清时：给菜单，别反问编号

用户只说「做个头像」「弄个封面」这类模糊需求时：

- **不要**反问「你要 ${actions[0]?.id ?? "A-001"} 还是别的编号」——用户不认识编号；
- **不要**让用户自己去翻 \`references/\`；
- 先跑一次检索，把候选按序号列成菜单。

${menuCmd}

转述成这个格式，一候选一行，编号放末尾：

\`\`\`text
1. 治愈绘本风方头像 · 上传照片整图重绘、保留五官，头像首选 · B-01
2. 水彩晕染方头像 · 笔触更淡、留白多，文艺风 · A-002 S-002 SP-01
3. 赛璐璐动漫头像 · 硬边高饱和，二次元 · A-002 S-004 SP-01

回「1 / 2 / 3」就按它出，也可以直接说「第 2 个换成竖版」。
\`\`\`

规则：

1. 候选 3～5 条，每条一句「长什么样 + 适合谁」，别把参数堆给用户。
2. 用户回数字或改口描述，都按他的选择走，不再确认一遍编号。
3. 用户两轮内没定下来，直接按第 1 条出，并说明「先按这个来，不合适我再换」。

## 交付之后，补一句「下一步可以这么说」

每次给完结果，末尾跟一句可复制的下一步，别让用户自己想措辞：

- 「换成 3:4 竖版再来一张」
- 「保持这个画风，把主体换成 ××」
- 「这张再压到 200KB 以内」

## 两种模式

**模式一 · 精准调用**：调用方给编号，你校验并渲染。
**模式二 · 自然语言推荐**：用户只给需求，按上一节给菜单，确认后走模式一。

## 编号体系（${label}）

编号前缀固定：A- 动作、S- 风格（音频域为 AV- 音色）、C- 主题色、
SP- 规格、P- 参数、K- 约束、B- 预设包。
组合顺序由包内入口决定，不要自己排。

### 动作（必填，单值）

${table(
  ["编号", "名称", "做什么", "允许风格", "允许参数"],
  actions.map((a) => [a.id, a.name, a.zh, a.allows.style ? "是" : "否", a.allows.param ? "是" : "否"]),
)}

### 按需查表（选号前读，不要凭记忆猜编号）

| 你需要 | 读这个文件 | 条数 |
|---|---|---|
| ${styleHead}编号与家族 | \`references/catalog-styles.md\` | ${styles.length} |
| 主题色编号与中英文提示词 | \`references/catalog-colors.md\` | ${catalog.colors.size} |
| 画幅 / 时长 / 格式规格 | \`references/catalog-specs.md\` | ${catalog.specs.size} |
| 参数预设 | \`references/catalog-params.md\` | ${catalog.params.size} |
| 约束编号 | \`references/catalog-constraints.md\` | ${catalog.constraints.size} |
| 全部预设包 | \`references/catalog-bundles.md\` | ${catalog.bundles.size} |
| 组合规则与错误码 | \`references/rules.md\` | - |
| 字段到 payload 的映射 | \`references/payload-mapping.md\` | - |${catalog.domain === "video" ? "\n| 白板讲解片：模式、分镜语法、排错 | `references/whiteboard-video.md` | - |" : ""}

表里没有的编号一律不要编；不确定就查表或交给入口报错。

### 常用预设包

${table(
  ["编号", "名称", "组合", "适用"],
  bundles.map((b) => [b.id, b.name, `${b.action}${b.styles?.length ? " + " + b.styles.join(",") : ""}${b.spec ? " + " + b.spec : ""}`, b.zh]),
)}

## 调用示例

${bundles
  .map(
    (b) => `**${b.name}**

\`\`\`
${b.id} | ${b.zh}
\`\`\``,
  )
  .join("\n\n")}

${
  options.hasBin
    ? `## 怎么跑（包内只读入口）

编号组合由包里自带的入口算，**不要自己拼 positive / params**。它内联了 catalog 与渲染代码，
装在哪个目录都能跑，不联网、不写盘、不发请求：

\`\`\`bash
node "<本 skill 目录>/bin/compose.mjs" --version     # 版本 + 构建指纹
node "<本 skill 目录>/bin/compose.mjs" validate      # catalog 结构与引用
node "<本 skill 目录>/bin/compose.mjs" list --domain ${catalog.domain}
node "<本 skill 目录>/bin/compose.mjs" build "${DOMAIN_EXAMPLE[catalog.domain].combo}"${DOMAIN_EXAMPLE[catalog.domain].extra ? " " + DOMAIN_EXAMPLE[catalog.domain].extra.replace(/^--ref (\S+)$/, '--ref "$1"') : ""}
node "<本 skill 目录>/bin/compose.mjs" search "把照片做成动漫短视频"
\`\`\`

三条硬规矩：

1. 出 payload 必须来自这个入口的输出，原样转述，不要加工字段。
2. 入口返回 \`ok:false\` 时，把 \`errors\` 原样给用户，别改编号重试后当作成功。
3. 入口只做编排：真要出图 / 出片 / 出声，交给宿主的媒体工具，或接 MCP 的 \`mediaforge_run\`。

宿主不允许执行命令时，只能给编号组合本身，并明确说明"没有经过校验"。
`
    : `## 怎么跑

本包没带只读入口，只能按上面的编号表回答"该怎么选号"。要拿经过校验的 payload，
请接 MCP（\`mediaforge_compose\`），或回仓库跑 \`node packages/gateway/src/cli.ts build\`。
`
}

## 执行侧

目标执行器由宿主或配置决定，本域可用 target：${module.targets.join(" / ")}。
宿主没有对应执行器时，**把缺执行器这件事告诉用户**，不要改编号硬凑。
${localVideoBlock(actions)}
## 禁止行为

- 不编造编号；不确定就查 references 或退回自然语言模式。
- 不手抄 payload：positive / negative / params 一律取入口输出，不自己拼。
- 不因为用户描述很细就绕过编号直接写提示词。
- 用户补充描述永远排在编号语义之后。
- 动作不允许${styleHead}时（如抠图、转码），不要硬塞编号。
- 不声称自己生成了${label}；你只产出编排结果。

## 校验失败时

把 errors 原样告诉用户并给修正建议，不要悄悄改编号后继续。
`;
}

function references(catalog: Catalog): Record<string, string> {
  const out: Record<string, string> = {};

  out["catalog-actions.md"] =
    `# 动作\n\n${table(
      ["编号", "名称", "kind", "中文", "英文", "runtime"],
      [...catalog.actions.values()].map((a) => [a.id, a.name, a.kind, a.zh, a.en, a.runtime.join(", ")]),
    )}\n`;

  out["catalog-styles.md"] =
    `# ${catalog.domain === "audio" ? "音色" : "风格"}\n\n${table(
      ["编号", "名称", "家族", "中文", "英文"],
      [...catalog.styles.values()].map((s) => [s.id, s.name, s.family ?? "-", s.zh, s.en]),
    )}\n`;

  out["catalog-colors.md"] =
    `# 主题色\n\n${table(
      ["编号", "名称", "色系", "中文", "英文提示词"],
      [...catalog.colors.values()].map((c) => [c.id, c.zh, c.family ?? "-", c.quoteZh ?? "-", c.promptEn ?? c.en]),
    )}\n`;

  out["catalog-specs.md"] =
    `# 规格\n\n${table(
      ["编号", "名称", "参数", "说明"],
      [...catalog.specs.values()].map((s) => [s.id, s.name, specLine(catalog, s), s.zh]),
    )}\n`;

  out["catalog-params.md"] =
    `# 参数\n\n${table(
      ["编号", "名称", "语义", "取值"],
      [...catalog.params.values()].map((p) => [p.id, p.name, p.zh, `\`${JSON.stringify(p.payload)}\``]),
    )}\n`;

  out["catalog-constraints.md"] =
    `# 约束\n\n${table(
      ["编号", "名称", "语义", "负面词"],
      [...catalog.constraints.values()].map((c) => [c.id, c.name, c.zh, c.negative.join(", ")]),
    )}\n`;

  out["catalog-bundles.md"] =
    `# 预设包\n\n${table(
      ["编号", "名称", "动作", "风格/音色", "规格", "参数", "约束", "适用"],
      [...catalog.bundles.values()].map((b) => [
        b.id,
        b.name,
        b.action,
        (b.styles ?? []).join(","),
        b.spec ?? "-",
        b.param ?? "-",
        (b.constraints ?? []).join(","),
        b.zh,
      ]),
    )}\n`;

  out["rules.md"] =
    `# 组合规则\n\n${table(
      ["规则", "级别", "code", "说明"],
      catalog.rules.map((r) => [r.id, r.level, r.code, r.message]),
    )}\n`;

  if (catalog.domain === "video") {
    out["whiteboard-video.md"] = `# 白板讲解片（VA-009 / local-video）

## 一、四种画面模式

| 模式 | 参数 | 出现方式 | 适合 |
| --- | --- | --- | --- |
| 逐笔单场景 | \`VP-09\` | 一张画布从上往下落墨，已画内容保留 | 讲解、科普、白板 |
| 双语义岛 | \`VP-10\` | 先左后右，左边保留；条目 ≥4 的页自动拆岛 | 两组概念、前后对照 |
| 多幕故事 | \`VP-12\` | 每页一张新纸，页头标幕号 | 人物、事件、叙事 |
| 程序动画 | \`VP-11\` | 卡片 / 箭头 / 精确文字滑入，无笔迹 | 流程、关系、结构 |

风格（\`VS-009\`～\`VS-013\`）决定纸色、墨色、重点色和底纹，与模式正交：同一个模式可以换风格，同一套风格也能跑四种模式。

## 二、分镜稿语法

\`\`\`md
---
title: 片名（进页头与文件名）
style: VS-010          # 可选，覆盖编号里的风格
voice: zh-CN-XiaoxiaoNeural   # 可选，覆盖配音音色
---

## 页标题｜版式
> 这一页的口播，逐字进 TTS 与字幕。

- 条目一
- 条目二

formula: a² + b² = c²      # 公式页用
note: 小字注解              # 任意页可用
steps: 第一步 | 第二步 | 第三步
left: 左岛标题:要点1,要点2
right: 右岛标题:要点3,要点4
camera: push                # 可选：static / push / pull / pan-left / pan-right
transition: wipe            # 可选：cut / fade / wipe / slide / zoom
\`\`\`

\`camera\` / \`transition\` 写在 frontmatter 就是全片默认，写在某一页里覆盖默认；
不写则按版式给（\`title\` / \`formula\` 推近，\`quote\` / \`end\` 拉远，\`steps\` 右摇，其余固定），
转场默认 \`fade\` 0.45s。镜头只动画面内容，页头页脚与字幕不动。

版式取值：

| 版式 | 画什么 | 必填字段 |
| --- | --- | --- |
| \`title\` | 大标题 + 手绘双下划线 + 口播 | \`title\` 或片名 |
| \`point\` | 标题 + 打勾条目（无条目时把口播当正文） | \`bullets\` 可选 |
| \`formula\` | 居中公式 + 手绘框 + 注解 | \`formula\` |
| \`steps\` | 编号圆点 + 竖线连接 | \`steps\` |
| \`compare\` / \`islands\` | 左右两栏卡片 + 中间箭头 | \`left\` / \`right\` |
| \`quote\` | 大字引文 + 出处 | \`title\` 或口播 |
| \`end\` | 收尾大字 + 双下划线 + 注解 | \`title\` 或 \`note\` |

不写 \`｜版式\` 时按内容自动判断：有 \`formula\` → 公式页，有 \`steps\` → 流程页，有 \`left/right\` → 对照页，第一页无条目 → 标题页。

## 三、分镜体检

渲染前自动跑一遍，告警打到 stderr 并写进 \`plan.json\` 的 \`lint\` 字段；也可单独跑：

\`\`\`bash
node packages/gateway/src/cli.ts lint ./storyboard.md          # 人读
node packages/gateway/src/cli.ts lint ./storyboard.md --json   # 机读
\`\`\`

| 代码 | 门槛 | 改法 |
| --- | --- | --- |
| \`NO_SCENES\` | 一页都没有（error） | 检查 \`##\` 分页 |
| \`LONG_NARRATION\` | 单页 > 60 字 | 拆页或压到 45 字内 |
| \`TOO_MANY_BULLETS\` | 条目 > 6 | 拆页或改 \`steps\` |
| \`MONOTONE_PAGES\` | 连续 ≥3 页同版式 | 换一页 \`formula\` / \`steps\` / \`quote\` |
| \`LONG_TITLE\` | 标题 > 16 字 | 压到 14 字内 |
| \`LONG_FORMULA\` | 公式 > 18 字符 | 拆成公式页 + 推导页 |
| \`TOO_MANY_STEPS\` / \`TOO_MANY_COLUMN_ITEMS\` | 步骤或单栏 > 5 | 第 6 条起不会渲染 |
| \`EMPTY_NARRATION\` | 没有口播 | 补一句，否则静音无字幕 |
| \`TOO_MANY_SCENES\` / \`LONG_VIDEO\` | 页数 > 12 / 估算 > 120s | 拆成两集 |

## 四、时长与配音

- 每页时长 = 该页配音音频时长 + \`holdSec\`（默认 0.4s），首尾另加 0.5s / 0.8s 呼吸。
- 没有可用 TTS 时按「4.6 字/秒」估时长，静音出片，字幕照旧。
- 配音后端优先级：\`edge-tts\`（\`python -m edge_tts\`）→ \`MEDIAFORGE_TTS_URL\`（OpenAI 兼容 \`/audio/speech\`）→ 静音。

## 五、产物

\`\`\`
<out>/
├─ <标题>.mp4     成片（h264 + aac）
├─ 字幕.srt       按页切句，纯口播页不出字幕（避免与正文重复）
├─ plan.json      每页起止、镜头转场、配音后端、体检结果
├─ poster.jpg     第二页画完的那一帧
├─ frames/        逐帧 PNG（改一页只重渲这一页）
└─ audio/         每页配音切片
\`\`\`

## 六、排错

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| \`NO_FFMPEG\` | 没有 ffmpeg | 装到 PATH，或设 \`MEDIAFORGE_FFMPEG\` |
| 片子没声音 | 没有 TTS 后端 | 装 \`edge-tts\`（\`pip install edge-tts\`）或配 \`MEDIAFORGE_TTS_URL\` |
| 中文变方块 | 缺中文字体 | 装「霞鹜文楷」或「思源黑体」，Windows 自带雅黑也可 |
| 某页字太多挤出画面 | 单页口播 / 条目过长 | 拆成两页，一页 2～3 句、≤5 条 |
| 字幕与画面重复 | 纯口播页 | 这是有意为之：该页把口播当正文写出来，不再压字幕 |
`;
  }

  out["payload-mapping.md"] = `# payload 字段映射
${catalog.domain} 域的 payload 形状：

\`\`\`json
{
  "domain": "${catalog.domain}",
  "target": "<执行目标>",
  "positive": "...",
  "negative": "...",
  "params": { ... },
  "assets": { "referenceImage": "...", "firstFrame": "...", "lastFrame": "...", "referenceAudio": "..." },
  "meta": { "actionId": "..." }
}
\`\`\`

不同 target 只影响 \`params\` 的键，**正向语义必须一致**。不要跨 target 混用参数键。
`;

  return out;
}

function galleryHtml(catalog: Catalog): string {
  const data = {
    domain: catalog.domain,
    actions: [...catalog.actions.values()],
    styles: [...catalog.styles.values()],
    specs: [...catalog.specs.values()],
    params: [...catalog.params.values()],
    constraints: [...catalog.constraints.values()],
    bundles: [...catalog.bundles.values()],
    colors: [...catalog.colors.values()],
  };
  const payload = JSON.stringify(data).replace(/</g, "\\u003c");
  const label = DOMAIN_LABEL[catalog.domain];

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MediaForge ${label}编号图鉴</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #fafaf8; color: #1c1c1e; }
  h1 { font-size: 21px; margin: 0 0 6px; }
  .sub { color: #6b6b70; font-size: 13px; margin-bottom: 20px; }
  .bar { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; position: sticky; top: 0; background: #fafaf8; padding: 8px 0; }
  .bar input { flex: 1; min-width: 200px; padding: 9px 12px; border: 1px solid #d8d8de; border-radius: 8px; font-size: 14px; background: #fff; }
  .chip { padding: 7px 12px; border: 1px solid #d8d8de; border-radius: 999px; background: #fff; font-size: 13px; cursor: pointer; }
  .chip.on { background: #1c1c1e; color: #fff; border-color: #1c1c1e; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin-bottom: 26px; }
  .card { border: 1px solid #e4e4e8; border-radius: 12px; padding: 12px 14px; background: #fff; cursor: pointer; }
  .card:active { background: #f4f4f6; }
  .card .id { font-size: 12px; color: #8e8e93; font-family: ui-monospace, monospace; }
  .card .nm { font-size: 15px; font-weight: 600; margin: 2px 0 6px; }
  .card .zh { font-size: 12.5px; line-height: 1.55; color: #55555a; }
  .h2 { font-size: 14px; letter-spacing: .04em; color: #6b6b70; text-transform: uppercase; margin: 0 0 10px; }
  .empty { color: #8e8e93; font-size: 13px; padding: 16px 0; }
  .toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); background: #1c1c1e; color: #fff; padding: 9px 16px; border-radius: 8px; font-size: 13px; opacity: 0; transition: opacity .2s; pointer-events: none; }
</style>
</head>
<body>
<h1>MediaForge · ${label}</h1>
<div class="sub">点卡片复制编号，拼起来发给 Agent。</div>
<div class="bar">
  <input id="q" placeholder="搜索编号 / 名称 / 标签">
  <span class="chip" data-f="all">全部</span>
  <span class="chip" data-f="actions">动作</span>
  <span class="chip" data-f="styles">${catalog.domain === "audio" ? "音色" : "风格"}</span>
  <span class="chip" data-f="specs">规格</span>
  <span class="chip" data-f="params">参数</span>
  <span class="chip" data-f="constraints">约束</span>
  <span class="chip" data-f="bundles">预设包</span>
  <span class="chip" data-f="colors">主题色</span>
</div>
<div id="out"></div>
<div class="toast" id="toast">已复制</div>
<script>
const DATA = ${payload};
const LABELS = { actions: "动作", styles: "${catalog.domain === "audio" ? "音色" : "风格"}", specs: "规格", params: "参数", constraints: "约束", bundles: "预设包", colors: "主题色" };
let filter = "all", keyword = "";
function esc(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
function match(it){
  if(!keyword) return true;
  const hay=[it.id,it.name,it.zh,it.en,(it.tags||[]).join(" "),it.family].join(" ").toLowerCase();
  return keyword.split(/\\s+/).every(w=>hay.includes(w));
}
function card(it){
  const tags=(it.tags||[]).map(t=>'<span style="font-size:11px;padding:2px 6px;border-radius:6px;background:#f2f2f4;color:#6b6b70;margin-right:4px">'+esc(t)+'</span>').join("");
  return '<div class="card" data-id="'+esc(it.id)+'"><div class="id">'+esc(it.id)+'</div><div class="nm">'+esc(it.name)+
    '</div><div class="zh">'+esc(it.zh||"")+'</div><div style="margin-top:8px">'+tags+'</div></div>';
}
function render(){
  const out=document.getElementById("out"); out.innerHTML="";
  let total=0;
  for(const k of Object.keys(LABELS)){
    if(filter!=="all"&&filter!==k) continue;
    const items=(DATA[k]||[]).filter(match);
    if(!items.length) continue;
    total+=items.length;
    out.insertAdjacentHTML("beforeend",'<div class="h2">'+LABELS[k]+' · '+items.length+'</div><div class="grid">'+items.map(card).join("")+'</div>');
  }
  if(!total) out.innerHTML='<div class="empty">没有匹配的编号</div>';
  document.querySelectorAll(".card").forEach(el=>el.addEventListener("click",()=>{
    const id=el.dataset.id;
    navigator.clipboard?.writeText(id).then(()=>{const t=document.getElementById("toast");t.style.opacity=1;setTimeout(()=>t.style.opacity=0,900);});
  }));
}
document.getElementById("q").addEventListener("input",e=>{keyword=e.target.value.trim().toLowerCase();render();});
document.querySelectorAll(".chip").forEach(el=>el.addEventListener("click",()=>{
  document.querySelectorAll(".chip").forEach(c=>c.classList.remove("on"));
  el.classList.add("on"); filter=el.dataset.f; render();
}));
document.querySelector('.chip[data-f="all"]').classList.add("on");
render();
</script>
</body>
</html>
`;
}

/** prompt 规约：把「怎么把编号渲染成一句话」写成机器可读的契约，避免各 Agent 各自发挥 */
function promptSpec(catalog: Catalog): string {
  const spec = {
    version: "1.0",
    domain: catalog.domain,
    grammar: "<action> [<style>…] [<color>…] [<spec>] [<param>] [<constraint>…] [--ref <asset>] | <customPrompt>",
    slots: {
      action: { required: true, multi: false, source: "actions", note: "只有一个动作，决定执行流" },
      style: { required: false, multi: true, source: catalog.domain === "audio" ? "voices" : "styles", note: "仅在 action.allows.style 为真时使用" },
      color: { required: false, multi: true, source: "colors", note: "主色 + 点缀色，仅在 action.allows.color 为真时使用" },
      spec: { required: false, multi: false, source: "specs", note: "画幅 / 时长 / 采样率" },
      param: { required: false, multi: false, source: "params", note: "数值预设，与动作语义配套" },
      constraint: { required: false, multi: true, source: "constraints", note: "只贡献负面词与保留项" },
      customPrompt: { required: false, multi: false, source: "user", note: "用户原话，永远排在编号语义之后" },
    },
    renderOrder: ["action", "styles", "colors", "spec", "param", "constraints", "customPrompt"],
    renderRules: [
      "风格按 weight 升序拼接，weight 相同按编号升序",
      "customPrompt 置于末尾，不得覆盖或改写编号语义",
      "negative 由 constraints.negative 去重后拼接，不添加臆测内容",
      "编号不存在时整条组合作废，不做近似替换",
    ],
    forbidden: [
      "把编号翻译成自由文本提示词",
      "动作不允许风格时硬塞风格编号",
      "同一槽位给多个动作",
      "忽略 errors 继续下发请求",
    ],
    examples: [...catalog.bundles.values()].slice(0, 3).map((b) => ({
      combo: [b.action, ...(b.styles ?? []), b.spec, b.param].filter(Boolean).join(" "),
      text: `${b.id} | ${b.zh}`,
    })),
    counts: {
      actions: catalog.actions.size,
      styles: catalog.styles.size,
      specs: catalog.specs.size,
      params: catalog.params.size,
      constraints: catalog.constraints.size,
      bundles: catalog.bundles.size,
      colors: catalog.colors.size,
    },
  };
  return JSON.stringify(spec, null, 2);
}

/** 资源包清单：带 sha256，宿主可以据此判断「这份风格包有没有被改过」 */
function resourceManifest(catalog: Catalog): string {
  const hash = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);
  const packs = [
    ["actions", [...catalog.actions.values()]],
    ["styles", [...catalog.styles.values()]],
    ["specs", [...catalog.specs.values()]],
    ["params", [...catalog.params.values()]],
    ["constraints", [...catalog.constraints.values()]],
    ["bundles", [...catalog.bundles.values()]],
    ["colors", [...catalog.colors.values()]],
  ] as const;

  const manifest = {
    version: "1.0",
    domain: catalog.domain,
    generatedAt: new Date().toISOString(),
    packs: packs.map(([name, items]) => ({
      name,
      count: items.length,
      hash: hash(items),
      ids: items.map((i) => i.id),
    })),

    hintsHash: hash(catalog.hints),
    rules: catalog.rules.map((r) => r.id),
  };
  return JSON.stringify(manifest, null, 2);
}

export function exportSkill(options: {
  outDir: string;
  catalog: Catalog;
  module: DomainModule;
  /** 发布版本号，写进 SKILL.md frontmatter；缺省 0.0.0（说明不是从发布流程导出的） */
  version?: string;
  /** 只读编排入口所在目录（内含 bin/compose.mjs）；缺省则导出纯文档包 */
  bundleDir?: string;
}): { files: string[] } {
  const root = options.outDir;
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, "references"), { recursive: true });
  mkdirSync(join(root, "gallery"), { recursive: true });

  const bundleBin = options.bundleDir ? join(options.bundleDir, "bin", "compose.mjs") : undefined;
  const hasBin = Boolean(bundleBin && existsSync(bundleBin));

  const files: string[] = [];
  const write = (rel: string, content: string) => {
    writeFileSync(join(root, rel), content, "utf8");
    files.push(rel);
  };

  write("SKILL.md", skillMd(options.catalog, options.module, { version: options.version ?? "0.0.0", hasBin }));
  for (const [name, content] of Object.entries(references(options.catalog))) write(join("references", name), content);
  write(join("references", "prompt-spec.json"), promptSpec(options.catalog));
  write(join("references", "resources.json"), resourceManifest(options.catalog));
  write("gallery/index.html", galleryHtml(options.catalog));

  if (hasBin && bundleBin) {
    mkdirSync(join(root, "bin"), { recursive: true });
    copyFileSync(bundleBin, join(root, "bin", "compose.mjs"));
    files.push("bin/compose.mjs");
  }

  return { files };
}
