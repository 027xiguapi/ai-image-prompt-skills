# MediaForge

跨 Agent 的结构化媒体编排框架：**图片 / 视频 / 音频三个领域模块 + 一套共享内核**。
融合 [handraw-style](https://github.com/yang0/handraw-style) 的编号规约与 [dsh-images](https://github.com/kadaliao/dsh-images) 的执行能力。

English: [`README.en.md`](README.en.md)

**一句话**：不让模型自由写提示词，改成「选编号 → 校验 → 编译成模型请求体」，一套内核分发到 SKILL 包 / OpenClaw 插件 / DSH Cordis 桥接 / MCP Server / 独立服务。

## 解决的两个问题

| 参考项目 | 长板 | 短板 | MediaForge 的做法 |
|---|---|---|---|
| handraw-style | 结构化编号、跨 Agent、加风格零代码 | 输出是自由文本，模型会改写；无组合校验；无执行层 | 加 `SemanticInstruction` 结构化 AST + RuleEngine + Builder，提示词由代码渲染 |
| dsh-images | 真能出图：多 Provider、凭据、附件、画廊 | 绑定 DSH；Recipe 是扁平文本；业务逻辑内嵌插件 | 编排抽到零依赖 kernel，执行下沉为可插拔 Executor，DSH 侧复用 dsh-images |

## 三个域

| 域 | 编号前缀 | 动作 | 默认执行目标 | 能力 |
|---|---|---|---|---|
| 图片 | `A-` `S-` `SP-` `P-` `K-` `B-` | 11 | `dsh-images` / `local` | 文生图 / 图生图 / 局部重绘 / 抠图 / 线稿 / 超分 / 裁切 / 压缩 / 改尺寸 / 转格式 / OCR |
| 视频 | `VA-` `VS-` `VSP-` `VP-` `VK-` `VB-` | 7 | `seedance` | 文生视频 / 图生视频 / 首尾帧 / 风格重绘 / 时长延展 / 局部擦除 / 转码 |
| 音频 | `AU-` `AV-` `ASP-` `AP-` `AK-` `AB-` | 6 | `tts` | TTS / 声音克隆 / 音乐生成 / 配音 / 人声分离 / 降噪 |

音频的「风格」目录是 `voices/`，编号 `AV-` 表示音色。三个域各 3 个预设包，落的是真实场景：奶茶头像、产品短片、短视频口播。

图片域的 11 个动作里，有 7 个默认走**本机执行器**（`local`）：压缩、改尺寸、转格式、放大、抠图、裁切调色、OCR。不联网、不花钱、不依赖模型。

## 快速开始

无需安装依赖，Node ≥ 22.18 直接运行 TS：

```bash
cd mediaforge

pnpm install                    # 建立 workspace 链接（各域互相 import）
pnpm test                       # 47 条回归（编排 26 + 执行 10 + 本地图像 11）

node packages/gateway/src/cli.ts domains    # 看三域是否加载
node packages/gateway/src/cli.ts validate   # 校验三份 catalog 结构与引用
node packages/gateway/src/cli.ts list --domain video

# 只编排，不发请求
node packages/gateway/src/cli.ts build "B-01 | 手里握着奶茶" --ref https://example.com/me.jpg
node packages/gateway/src/cli.ts build "VB-02 | 镜头慢慢推近" --first ./frame.png
node packages/gateway/src/cli.ts build "AB-01 | 今天上新了三款奶茶"

# 编排 + 执行（没有配置时用 mock，产出可打开的 SVG，不联网不花钱）
node packages/gateway/src/cli.ts run "VA-001 VS-008 VSP-02 | 产品特写" --out out/vid

# 本机图像工具：真处理，不调模型（详见 docs/05-本地图像工具.md）
node packages/gateway/src/cli.ts run "A-008 P-05 | 压到网页用" --ref ./photo.jpg --out out/c   # 压缩
node packages/gateway/src/cli.ts run "A-009 SP-02 | 改成 3:4"   --ref ./photo.jpg --out out/r   # 改尺寸
node packages/gateway/src/cli.ts run "A-010 P-07 | 转成 png"    --ref ./photo.jpg --out out/f   # 转格式
node packages/gateway/src/cli.ts run "A-006 P-06 | 放大两倍"    --ref ./photo.jpg --out out/u   # 放大
node packages/gateway/src/cli.ts run "A-004 | 去背景"           --ref ./photo.jpg --out out/k   # 抠图
node packages/gateway/src/cli.ts run "A-011 P-08 | 识别文字"    --ref ./photo.jpg --out out/o   # OCR → .txt

# 自然语言检索（跨三域，自动路由）
node packages/gateway/src/cli.ts search "把照片做成动漫风的竖屏短视频"
node packages/gateway/src/cli.ts search "帮我把这张图抠出来换白底"

# 导出三份 SKILL 包 + 画廊
node packages/gateway/src/cli.ts export --out dist

node packages/service-http/src/server.ts    # 本地 API：/health /domains /compose /generate
node packages/adapter-mcp/src/server.ts     # MCP stdio server

pwsh -File .\pack.ps1           # 打包成 dist/mediaforge-<版本>.zip（排除 node_modules / out / dist）
```

## 分层

```
接入层     Agent 对话 / 小程序 / 批量脚本 / CLI / MCP
网关层     gateway：域注册、按编号识别域、跨域检索、compose / run
领域层     domain-image / domain-video / domain-audio：前缀 + catalog + builder
内核层     kernel：Resolver → RuleEngine → ProcessorChain → Builder → Executor
执行层     local（sharp + tesseract）/ dsh-images / sd / flux / midjourney / preprocess / seedance / kling / tts / mock
```

四条硬边界：

1. `kernel` 不认识任何具体媒体——它只认识「动作 / 项 / 规则 / 流水线 / payload」。
2. `domain-*` 之间不互相 import，也不 import gateway；依赖只能向下。
3. 编号 ≠ 提示词，必须先编译成 AST 再渲染。
4. `compose()` 只产出 payload，从不发请求；`run()` 是唯一发请求的入口。

## 目录

```
packages/
  kernel/             共享内核（零依赖）
    src/              types / domain / catalog / resolver / rule-engine / pipeline / search
                      / compose / run / config / export-skill
    src/executors/    mock / http（openai-images, generic）/ router
  domain-image/       图片域：catalog + sd / flux / midjourney / dsh-images / preprocess / local
  domain-video/       视频域：catalog + seedance / kling / generic-video / video-edit / ffmpeg
  domain-audio/       音频域：catalog(voices/) + tts / music / audio-proc
  executor-local/     本机图像执行器：sharp（压缩/尺寸/格式/放大/抠图）+ tesseract.js（OCR）
    test/             local.test.ts（11）
  gateway/            域注册、识别、跨域检索、CLI
    test/             compose.test.ts（26）+ run.test.ts（10）+ demo.ts
  adapter-skill/      形态 A：导出 SKILL 包
  adapter-openclaw/   形态 B：OpenClaw 轻插件（注入式，无 SDK 依赖）
  adapter-cordis-dsh/ 形态 C：DSH 桥接（复用 dsh-images 执行）
  adapter-mcp/        形态 D：MCP stdio server
  service-http/       本地 HTTP API，给小程序 / 网页用
docs/
  00-架构设计.md       完整方案与取舍（v0.1 起）
  01-接入指南.md       各 Agent 的接入步骤
  02-数据规约.md       字段表、编号规范、新增流程
  03-静态图链路交付.md  阶段一（图片链路）交付细节
  04-三域架构.md        三域拆分：结构、路由、扩展步骤、与 v0.1 差异
  05-本地图像工具.md     压缩 / 尺寸 / 格式 / 放大 / 抠图 / OCR 的实现与取舍
vendor/tessdata/       离线 OCR 语言包（chi_sim + eng，约 30MB）
```

## 一个真实例子

同一组语义，三个域各编译一次：

```
图片：B-01   （A-002 + S-012 + SP-01 + P-02 + K-01 K-04）| 手里握着奶茶（附图）
视频：VB-02  （VA-002 + VS-002 + VSP-01 + VP-03 + VK-01 VK-04）| 镜头慢慢推近（首帧）
音频：AB-01  （AU-001 + AV-001 + ASP-02 + AP-01 + AK-03）| 今天上新了三款奶茶
```

图片目标 `dsh-images` 的输出：

```json
{
  "domain": "image",
  "target": "dsh-images",
  "positive": "img2img restyle, preserve the composition and subject of the reference image, gentle storybook illustration, soft muted palette, rounded shapes, warm light, 手里握着奶茶, facial features, identity",
  "negative": "different face, changed facial identity, deformed hands, extra fingers, distorted anatomy, extra limbs",
  "params": { "prompt": "...", "size": "1024x1024", "aspect_ratio": "1:1", "strength": 0.55, "image_weight": 1.5 },
  "assets": { "referenceImage": "https://example.com/me.jpg" }
}
```

视频目标 `seedance` 的输出（只改 `params` 的键，正向语义与图片同源同构）：

```json
{
  "domain": "video",
  "target": "seedance",
  "params": { "duration": 5, "fps": 24, "ratio": "9:16", "strength": 0.8, "guidance": 8.5, "first_frame_image": "./frame.png" }
}
```

这就是「准确」的可验证形态：编号到语义的渲染由代码固定，换模型只换映射。

## 分发矩阵

| 运行时 | 推荐形态 | 说明 |
|---|---|---|
| DSH | Cordis 桥接 + dsh-images | 复用其 Provider、凭据、附件与画廊；桥接只负责选号校验与 payload |
| Codex / WorkBuddy | SKILL 包（三份） | 放进 skills 目录；`MediaForge-image` / `-video` / `-audio` 各管一域，避免一次加载三套编号 |
| Claude Code | SKILL 包 + MCP | `.mcp.json` 指向 `packages/adapter-mcp/src/server.ts` |
| 千文 / 豆包 | MCP + 知识库 | 无 SKILL 契约加载器，走 MCP 或 RAG 降级 |
| 自研小程序 | gateway + HttpExecutor | 直接 import gateway，前端只选编号 |

## 执行器配置

`compose()` 只产 payload，`run()` 才发请求。执行器由配置文件决定，不写死在代码里：

```json
{
  "executors": [
    { "type": "http", "id": "dsh-images", "flavor": "generic",
      "baseUrl": "http://127.0.0.1:8080", "path": "v1/images",
      "media": ["image"], "targets": ["dsh-images"] },
    { "type": "http", "id": "seedance", "flavor": "generic",
      "baseUrl": "https://ark.cn-beijing.volces.com/api/v3",
      "path": "contents/generations/tasks", "apiKey": "env:ARK_API_KEY",
      "media": ["video"], "targets": ["seedance"] },
    { "type": "http", "id": "tts", "flavor": "generic",
      "baseUrl": "http://127.0.0.1:9100", "path": "v1/tts",
      "media": ["audio"], "targets": ["tts", "audio-proc"] },
    { "type": "mock", "id": "mock" }
  ]
}
```

- `media` 限定这个执行器承载哪些媒体，`targets` 限定哪些目标，两个都是硬条件；
- 缺执行器明确返回 `NO_EXECUTOR`，不返回空资产、不静默降级；
- `apiKey` 支持 `env:VAR`，变量缺失直接报错，不会拿空密钥发请求；
- mock 永远排最后，只做兜底，产出按媒体类型不同的 SVG 卡片（图片卡片 / 视频帧条 / 音频波形）。

## 状态

| 模块 | 状态 |
|---|---|
| kernel：类型 / 加载校验 / 解析 / 规则 / 流水线 / 检索 / 编排 | 可用 |
| domain-image：11 动作 / 13 风格 / 5 规格 / 8 参数 / 6 约束 / 3 包 | 可用（7 个动作走本机执行器） |
| domain-video：7 动作 / 8 风格 / 5 规格 / 4 参数 / 5 约束 / 3 包 | 可用（映射 + mock，未接真实 Provider） |
| domain-audio：6 动作 / 6 音色 / 4 规格 / 3 参数 / 4 约束 / 3 包 | 可用（映射 + mock，未接真实 Provider） |
| executor-local：压缩 / 改尺寸 / 转格式 / 放大 / 抠图 / OCR | 可用（sharp + tesseract，离线跑通） |
| 执行层：mock / http / router / 配置 | 可用 |
| gateway + CLI + 47 条测试 | 可用 |
| service-http / adapter-mcp / adapter-skill | 可用（冒烟通过） |
| adapter-openclaw / adapter-cordis-dsh | 可用，单测通过，待宿主联调 |
| 跨域串联（先出图再动起来）、画布、帧序列 | 未开始 |
| 抠图走 ML（`@imgly/background-removal-node` 未装成，当前只有纯色泛洪） | 待定 |

详细设计见 [`docs/00-架构设计.md`](docs/00-架构设计.md)、[`docs/04-三域架构.md`](docs/04-三域架构.md) 与 [`docs/05-本地图像工具.md`](docs/05-本地图像工具.md)。
