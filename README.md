# 奶茶圈

> 对外品牌叫**奶茶圈**；GitHub 仓库名 `ai-image-prompt-skills`；引擎与代码标识统一为 `milktea`（包名 `@milktea/*`、`milktea.config.json`、MCP / SKILL 包名）。
> 品牌名只用于用户可见的界面与文档，代码标识统一用英文 `milktea` 且与仓库名解耦——这样 `import "@milktea/kernel"` 不会被品牌 / 仓库改名波及。

跨 Agent 的结构化媒体编排框架：**图片 / 视频 / 音频三个领域模块 + 一套共享内核**。
融合 [handraw-style](https://github.com/yang0/handraw-style) 的编号规约、[dsh-images](https://github.com/kadaliao/dsh-images) 的执行与画廊、[dsh-drawai](https://github.com/fourzkw/dsh-drawai) 的时间轴与画布。

[English](docs/README_EN.md)

![奶茶圈工作台演示](docs/assets/demo.gif)

**官网**：[https://naichaquan.com/](https://naichaquan.com/)

### 加入 QQ 群

有问题、想提需求、想交流玩法，扫码进群：

<img src="docs/assets/qq-group.jpg" width="260" alt="奶茶圈 QQ 群二维码">

### 两条安装命令

```bash
# 一条命令装 WorkBuddy Skill 包（12 个 skill + MCP 入口）
curl -fsSL https://raw.githubusercontent.com/027xiguapi/ai-image-prompt-skills/main/scripts/install.mjs | node

# 一条命令拉起工作台（页面 + /api 同进程）
git clone https://github.com/027xiguapi/ai-image-prompt-skills.git && cd ai-image-prompt-skills && pnpm install && pnpm --filter @milktea/web dev
```

安装脚本是幂等的：下载最新 WorkBuddy 发布包，把 skill 装到 `~/.workbuddy-ai/skills/`、MCP bundle 装到 `~/.workbuddy-ai/mcp/`，并合并写入 `~/.workbuddy-ai/mcp.json`，不动其他 server。手动安装见 [`docs/01-接入指南.md`](docs/01-接入指南.md)。

**一句话**：不让模型自由写提示词，改成「选编号 → 校验 → 编译成模型请求体」，一套内核分发到 SKILL 包 / OpenClaw 插件 / DSH Cordis 桥接 / MCP Server / 工作台页面。

## 解决的两个问题

| 参考项目 | 长板 | 短板 | MilkTea 的做法 |
|---|---|---|---|
| handraw-style | 结构化编号、跨 Agent、加风格零代码 | 输出是自由文本，模型会改写；无组合校验；无执行层 | 加 `SemanticInstruction` 结构化 AST + RuleEngine + Builder，提示词由代码渲染 |
| dsh-images | 真能出图：多 Provider、凭据、附件、画廊 | 绑定 DSH；Recipe 是扁平文本；业务逻辑内嵌插件 | 编排抽到零依赖 kernel，执行下沉为可插拔 Executor，DSH 侧复用 dsh-images |

## v0.4：三项目融合

三个项目其实是一条流水线的三段：**规约（handraw-style）→ 单张执行 + 画廊（dsh-images）→ 时序 / 交互 / 版本（dsh-drawai）**。v0.4 把缺的两段补进内核：

| 新能力 | 模块 | 补的是谁的位 |
|---|---|---|
| 资产仓（sha 去重 + 派生链） | `kernel/assets.ts` | dsh-images 的画廊 |
| 能力表（目标能干什么） | `kernel/capabilities.ts` | dsh-images 多模型 / dsh-drawai 画布与序列 |
| 时间轴 IR（镜头 → 帧计划） | `kernel/timeline.ts` | dsh-drawai 帧序列 |
| 原子编辑 + 撤销栈 | `kernel/ops.ts` | dsh-drawai 双向人 AI 编辑 |
| 画布文档（可与时间轴互转） | `kernel/canvas.ts` | dsh-drawai 交互式画布 |
| 凭据解析链（env / file / keychain） | `kernel/secrets.ts` | dsh-images 凭据 |
| 四个动作的门面 | `packages/studio` | 把上面六块拼起来 |
| ComfyUI 本地动画 | `domain-video` 新 target `comfyui` + `VA-008` | dsh-drawai 本地动画闭环 |

设计细节与取舍见 [`docs/06-v0.4-三项目融合.md`](docs/06-v0.4-三项目融合.md)。

## 前端工作台

工作台是 `packages/web`，**一整个 Next.js 应用**：页面（App Router）和 `/api/*` 接口都在同一个进程里，不再有独立后端、反向代理或第二套页面。

```powershell
pnpm install
pnpm --filter @milktea/web dev     # http://127.0.0.1:3000
# 或 pnpm --filter @milktea/web build && pnpm --filter @milktea/web start
```

数据目录默认 `<repo>/studio`，可用 `MILKTEA_STUDIO_DIR` / `MILKTEA_CONFIG` 覆盖。结构、路由表与迁移映射见 [`docs/10-Next工作台.md`](docs/10-Next工作台.md)，包内说明见 [`packages/web/README.md`](packages/web/README.md)。

可选的 QQ 互联登录与积分（登录后生成类接口按次扣分，未登录匿名可用）见 [`docs/15-QQ登录与积分.md`](docs/15-QQ登录与积分.md)；凭据配置模板见 `packages/web/.env.example`。

### 对象存储（七牛云）

编辑完的图片、模型生成的图、工具栏产物、设计稿导出的 PNG、创作台二次创作结果，**都会在落本地画廊的同时自动同步一份到七牛云**。配置了才上传，没配就是纯本地，行为不变。

```bash
# packages/web/.env.local（或 milktea.config.json 的 storage 段）
QINIU_ACCESS_KEY=xxx
QINIU_SECRET_KEY=xxx
QINIU_BUCKET=你的空间名
QINIU_DOMAIN=https://img.example.com   # 与该空间绑定的 CDN 域名
QINIU_REGION=z0                        # z0 华东 / z1 华北 / z2 华南 / na0 北美 / as0 东南亚
```

- **对象键**：`{QINIU_PREFIX}/image|video|audio/YYYY/MM/{sha256 前 16 位}.{ext}`，同一份字节永远同一个 key，天然去重不产生垃圾对象。
- **落库字段**：画廊条目多一个 `oss` 字段（`key` / `url` / `status` / `uploadedAt` / `error`），前端展示与分享直接用 `url`。
- **上传失败不阻断业务**：本地文件照旧可用，条目记 `oss.status=failed` 并带错误原因，下次同字节入库或调用同步接口会自动重试。
- **直出 CDN**：`GET /api/asset?id=xxx` 对已上传的条目 302 到 CDN；画布编辑与下载走 `?local=1` 本地代理（避免跨域把 canvas 染脏导致导出失败）。`MF_ASSET_CDN=0` 可整体关掉跳转，全部走本地代理。
- **私有空间**：`QINIU_PRIVATE=1` 时返回带 `e` + `token` 的签名地址（默认 7 天）。
- **存量补传**：先上线再配存储的话，调一次 `POST /api/storage/sync?limit=100` 把已有的图片/视频/音频追平；`GET /api/storage` 看配置状态与待传条数。JSON 画布、OCR 文本这类非二进制产物只留本地。

细节（对象键规约、私有空间、CDN 直出与本地代理的取舍、接口表）见 [`docs/17-对象存储.md`](docs/17-对象存储.md)。

### PostgreSQL 用户管理

`packages/web` 另带一套 PostgreSQL 账号体系（与 QQ 登录并存、cookie 独立），包含注册登录、服务端会话、角色（admin/user）、启停、密码修改、分页搜索与操作审计：

```bash
pnpm --filter @milktea/web db:init   # 建库/建表/写 .env.local/播种管理员；默认 admin@milktea.local
pnpm --filter @milktea/web dev
# /login 登录；管理员顶栏出现「用户管理」，或访问 /users
```

连接串只从 `DATABASE_URL` 读取，模板见 `packages/web/.env.example`；`db:init` 的管理员连接、库名、初始管理员均可用 `MT_ADMIN_DATABASE_URL` / `MT_DB_*` / `MT_ADMIN_*` 环境变量覆盖。密码用 scrypt 加盐哈希，会话 token 只以 SHA-256 摘要落库。接口：`POST /api/auth/{register,login,logout}`、`GET /api/auth/me`、`GET|POST /api/users`、`GET|PATCH|DELETE /api/users/:id`、`GET /api/audit`。未配置数据库时只有这些接口报 503，工作台其余功能不受影响。

### PostgreSQL 积分钱包

注册账号即送 100 积分，生成类接口（`/generate` 2、`/run` 2、`/remix` 3、`/compose` 1）成功后按次扣费；余额不足返回 402。积分数据落在同一套 PostgreSQL：`credit_accounts`（余额，带 `balance >= 0` 约束）、`credit_ledger`（流水）、`credit_packages`（套餐）、`credit_orders`（订单）。余额变动与订单支付确认都在单条 SQL 的 CTE 里原子完成，不会出现扣成负数或重复到账。

`/wallet` 页面可查余额、流水、订单并购买积分包。支付走**易支付聚合通道**（彩虹易支付同协议）：下单 → 收银台/扫码 → 异步通知验签 → 幂等入账，金额以订单快照为准；未配置 `EPAY_*` 时自动退回模拟支付，方便本地开发。管理员还能赠分/扣分、上下架套餐、确认订单，查看全站账户与流水。接口：`GET /api/wallet/{me,ledger,packages}`、`GET|POST /api/wallet/orders`、`GET /api/wallet/orders/:id`、`POST /api/wallet/orders/:id/{pay,cancel}`、`GET|POST /api/wallet/epay/notify`、`GET /api/wallet/epay/return`、`GET /api/wallet/admin/{stats,accounts,ledger,orders,packages}`、`POST /api/wallet/admin/grant|packages`、`PATCH /api/wallet/admin/packages/:code`。接入步骤见 `docs/16-充值支付接入.md`。QQ 登录仍走原有的 `studio/accounts.json` 积分，两套独立互不干扰。

页面按 handraw-style 的编号画廊风格做：米白底 + 砖红主色，**画廊页给每条资产发一个编号**（`MF-001`、`MF-002`…，按入库倒序稳定编号），有分类筛选（全部/图片/文本/画布/快照）和 1x / 2x 缩略图档位，点卡片直接进工具台。七个页面：

| 页面 | 做什么 |
|---|---|
| 画廊 | 编号网格、分类计数、体积占比条；支持整页拖拽上传 |
| 图库 | 参考图 / 模板 / 案例样张三库合成一个网格（2040 条），按「类型 → 分类」两级 chip 加关键词搜索筛，点卡片按类型进各自的详情面板；详情里的「二次创作」带着这张图的参数去创作台 |
| 创作台 | 一句话让智能体配版式 / 画风 / 主题色，或直接选模板填主体；**参数设置默认收起**，只留一行摘要（版式 · 画幅 · 画风 · 主色 / 点缀），要改再展开 |
| 工具 | 单条资产的大图预览 + 全字段信息；压缩、改尺寸、转格式、放大、去背景、OCR 一键跑；原子编辑队列（缩放/裁切/调色/文字/擦除）与撤销、重做 |
| 画布 | 新建画布、从画廊图片资产加图层（等比居中）、鼠标拖动改位置、保存画布、一键转成时间轴 |
| 时间轴 | 编辑镜头（起始秒 / 时长 / 动作 / 目标），可从已保存的画布载入，编译成帧计划，出问题会列 error / warn |
| 快照 | 保存与浏览会话快照 |
| 能力表 | 11 个 Provider 的媒体、蒙版、序列、本地执行、凭据要求 |

前端样式已统一到 **Tailwind CSS v4**：`packages/web/app/globals.css` 里 `@theme` 定义设计令牌（纸感米白 + 砖红），`@layer base/components` 用 `@apply` 组装工具类；页面继续用 `panel` / `tile` / `chip` 这类语义类，新代码可直接写工具类。细节见 [`packages/web/README.md`](packages/web/README.md)。

页面用到的接口都在同一个 Next 进程里：`GET /api/asset?id=`（原图二进制）、`GET /api/gallery?id=`、`POST /api/tools`（本机工具，服务端把 assetId 解析成真实文件再交给 local 执行器），加上 `/api/gallery` `/api/ops` `/api/timeline` `/api/snapshots` `/api/capabilities` `/api/canvas`。

## 图库（三类合一）

编号能记住，但「长什么样」「该怎么写」得看得见。原来分成「参考图 / 模板 / 案例」三个页面，现在合成一个**图库**页：一个网格里混着 170 张版式参考图、191 条提示词模板、1679 张上游案例样张，用两层 chip 加搜索框筛：

- **类型**：全部 2040 / 版式参考 170 / 提示词模板 191 / 案例样张 1679；
- **分类**：版式五类（社媒卡 24 / 信息图 38 / 漫画分镜 71 / IP 设计 13 / 电商 24）在前，模板与样张共用的九类（照片 299 / 手绘 49 / 杂志海报 551 / 知识图解 94 / 3D 手办 279 / 表情 103 / 插画 348 / 产品 71 / 漫画 76）在后，选「版式参考」时只出前五类；
- **搜索**：编号、标题、关键词、版式说明、模板正文、案例提示词一起搜；
- 卡片角标标类型（版式 / 模板 / 样张），点开按类型分派到对应详情面板：版式给比例 + 规格 + 动作 + `build` 命令，模板给正文 + 构图光线配色 + 同类样张，样张给提示词 + 来源仓库 + 许可；
- 接口没动，仍是 `GET /references`、`GET /templates`、`GET /cases` 三个，前端一次性预取后在本地合并、筛选（每批 240 条分批渲染）。

三份数据各自的来源与许可：

- **版式参考图**：与 handraw-style 图鉴一一对应（`SC-001`…`EC-024`），清单由 `scripts/build-references.mjs` 从上游图鉴生成，重建见 [`docs/07-参考图库.md`](docs/07-参考图库.md)；
- **提示词模板**：改编自 8 个公开 prompt 合集（MIT / Apache-2.0 / CC BY 4.0 / CC0），**品牌与工作室名已替换成风格描述**，署名随分类保留，见 [`docs/08-提示词模板库.md`](docs/08-提示词模板库.md)；
- **案例样张**：八个上游仓库共 1679 张缩略图（原 1829 条，去重掉 150 条镜像重复，`node scripts/dedup-case-images.mjs` 可复现），压缩与入库流程见 [`docs/09-案例图库.md`](docs/09-案例图库.md)。

署名保留在 `references/README.md`、各详情面板与 `index.json.sources` 三处。

接口：`GET /references`（清单）、`GET /templates`（九类 + 191 条，每条带 `thumbs`）、`GET /cases`（1679 条 + 来源/分类分布）、`GET /refs/<file>`（图片本体，限制在 `references/` 目录内）。新增类型只要放图 + 往 `references/manifest.json` 里补一条，前端不用改代码。

## 二次创作（复用一张图的参数，换自己的产品）

图库 → 选一张喜欢的图 → 详情里点「二次创作（换我的产品）」，跳到 `/create?remix=ref:EC-005`：

1. 左边是选中的那张图，**版式 / 画幅 / 画风 / 主色 / 点缀色都从它继承**，在「参数设置」里（默认收起，标题行就是一行摘要）；
2. 右边上传自己的产品图（进图库、可复用），填商品名、一句话卖点、3～5 条核心卖点；
3. 点「用这套版式生成」→ `POST /api/remix`。

`/api/remix` 两条路：配了图生图执行器就走模型（`A-002` + `referenceImage`，模型拿到的是产品图 + 版式原文拼出来的提示词）；只有 mock 时自动回落到 **本机版式合成** `composeLayoutPoster()`（`packages/executor-local/src/poster.ts`，sharp 排左文案 / 右产品 / 底部色带），所以没接模型也一定出图。产物照常入库、带 `tags: ["remix"]`，可继续去工具台精修。

配色只在 `catalog/colors` 里有中文名，落地色值由 `paletteHex()` 兜底（`#rrggbb` / 中文色名 / family 三级）。

## 白板讲解片（`VA-009` · 本机出片）

参考 [whiteboard-teacher-video](https://github.com/liangdabiao/whiteboard-teacher-video)、
[hand-drawn-explainer-video-nikola](https://github.com/hi-nikola/hand-drawn-explainer-video-nikola) 与
[fy-code-animation](https://github.com/Akillll-DuoHe/fy-code-animation)
的做法，视频域补了一条**完全不调模型**的出片路线：画面由代码逐笔画出、配音逐句合成、字幕压进画面、ffmpeg 出 mp4。
零生图成本，同一份分镜两次渲染像素一致，改一页只重渲那一页。

```bash
# 先体检：字数 / 条目 / 版式节奏 / 估算时长（几毫秒，不出片）
node packages/gateway/src/cli.ts lint examples/whiteboard/pythagoras.md

# 竖屏白板：分镜稿 → 成片（约 20 秒，6 页 32 秒示例）
node packages/gateway/src/cli.ts run "VB-04" --script examples/whiteboard/pythagoras.md --out out/lesson

# 程序动画（横屏卡片 / 流程 / 精确文字）
node packages/gateway/src/cli.ts run "VB-06" --script examples/whiteboard/program-flow.md --out out/lesson

# 双语义岛（先画左，再画右，左边保留）
node packages/gateway/src/cli.ts run "VB-07" --script examples/whiteboard/islands.md --out out/lesson
```

四种画面模式，用参数编号选，也可以 `--mode` 临时覆盖：

| 模式 | 编号 | 出现方式 | 适合 |
|---|---|---|---|
| 逐笔单场景 | `VP-09` | 一张画布从上往下落墨，已画内容保留 | 讲解 / 科普 / 白板 |
| 双语义岛 | `VP-10` | 先左后右，条目 ≥4 的页自动拆岛 | 两组概念、前后对照 |
| 多幕故事 | `VP-12` | 每页一张新纸，页头标幕号 | 人物、事件、叙事 |
| 程序动画 | `VP-11` | 卡片 / 箭头 / 精确文字滑入，无笔迹 | 流程、关系、结构 |

风格 `VS-009`～`VS-013`（课堂笔记 / 白板马克笔 / 黑板粉笔 / 暖光故事 / 深色科技）与模式正交，决定纸色、墨色、重点色与底纹。

分镜里还能写**镜头**与**转场**，让片子不像翻 PPT：

| 键 | 取值 | 说明 |
|---|---|---|
| `camera` | `static` / `push` / `pull` / `pan-left` / `pan-right` | 3～5% 的推拉摇，只作用于画面内容；页头、页码、页脚、字幕不动 |
| `transition` | `cut` / `fade` / `wipe` / `slide` / `zoom` | 进这一页时的接缝，默认 `fade` 0.45s；`--transition cut` 可全硬切 |

两者都写在 frontmatter 就是全片默认，写在某一页里覆盖默认；不写则按版式给（`title` / `formula` 推近、`quote` / `end` 拉远、`steps` 右摇）。
转场是 SVG 级合成（嵌套 `<svg>` + 裁剪 / 位移 / 透明度），不落地中间 PNG，所以转场帧仍是时间的纯函数。

分镜稿是唯一事实来源（`## 页标题｜版式` + `>` 口播 + 条目 / 公式 / 流程），语法见
[`skills/workflows/whiteboard-teacher-video/references/storyboard.md`](skills/workflows/whiteboard-teacher-video/references/storyboard.md)。

渲染前会先跑一遍**分镜体检**（`lintStoryboard`）：单页字数、条目数、标题长度、公式长度、连续同版式、全片时长，
告警打到 stderr 并写进 `plan.json` 的 `lint` 字段——注定挤成墙的稿子，不必等渲完 32 秒才发现。

产物：`<标题>.mp4`（h264 + aac）、`字幕.srt`、`plan.json`（每页起止 + 镜头转场 + 配音后端 + 体检结果）、`poster.jpg`、`frames/`、`audio/`。

依赖只有 ffmpeg；配音按 `edge-tts` → `MILKTEA_TTS_URL` → 静音 依次降级，降级了 `plan.json` 的 `tts.used` 会是 `none`，不会假装配好。
实现见 [`packages/executor-video`](packages/executor-video)（逐笔 / 程序两套渲染引擎 + 分镜解析 + 转场合成 + 体检 + TTS + 编码），排错见
[`references/troubleshooting.md`](skills/workflows/whiteboard-teacher-video/references/troubleshooting.md)。

## 三个域

| 域 | 编号前缀 | 动作 | 默认执行目标 | 能力 |
|---|---|---|---|---|
| 图片 | `A-` `S-` `SP-` `P-` `K-` `B-` | 11 | `dsh-images` / `local` | 文生图 / 图生图 / 局部重绘 / 抠图 / 线稿 / 超分 / 裁切 / 压缩 / 改尺寸 / 转格式 / OCR |
| 视频 | `VA-` `VS-` `VSP-` `VP-` `VK-` `VB-` | 9 | `local-video` / `seedance` / `comfyui` | 文生视频 / 图生视频 / 首尾帧 / 风格重绘 / 时长延展 / 局部擦除 / 转码 / 帧序列动画 / **白板讲解片** |
| 音频 | `AU-` `AV-` `ASP-` `AP-` `AK-` `AB-` | 6 | `tts` | TTS / 声音克隆 / 音乐生成 / 配音 / 人声分离 / 降噪 |

音频的「风格」目录是 `voices/`，编号 `AV-` 表示音色。三个域各 3 个预设包，落的是真实场景：奶茶头像、产品短片、短视频口播。

图片域的 11 个动作里，有 7 个默认走**本机执行器**（`local`）：压缩、改尺寸、转格式、放大、抠图、裁切调色、OCR。不联网、不花钱、不依赖模型。

## 快速开始

无需安装依赖，Node ≥ 22.18 直接运行 TS：

```bash
cd ai-image-prompt-skills

pnpm install                    # 建立 workspace 链接（各域互相 import）
pnpm test                       # 114 条回归（编排 26 + 执行 10 + 接线 4 + 本地图像 13 + 白板视频 13 + Studio 13 + MCP 22）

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

# Studio（v0.4）：画廊 / 时间轴 / 能力表
node packages/gateway/src/cli.ts gallery --dir studio --limit 5     # 产物清单与会话统计
node packages/gateway/src/cli.ts studio --dir studio                # 全量清单（含能力表）
node packages/gateway/src/cli.ts plan ./timeline.json               # 编译帧计划 + 能力校验
node packages/gateway/src/cli.ts build "VA-008 VP-05 | 产品三段分镜" --first ./frame.png   # 序列动作 → comfyui

# 导出三份 SKILL 包 + 画廊（打包内只读入口 bin/compose.mjs）
pnpm export:skill                          # = build:skill + export，产物 dist/skill-{image,video,audio}
node scripts/verify-skill.mjs              # 验收：包自包含（脱离仓库可跑）+ 与仓库行为一致

# 图库 SKILL：2040 条视觉资产（170 版式 + 191 模板 + 1679 案例）打成可安装包
pnpm sync:layouts                           # 解析上游 LAYOUTS.md → 170 条版式官方原文（references/layouts/）
pnpm build:library                         # 产物 dist/skill-library（含画廊与缩略图，约 60 MB）
node scripts/verify-library-skill.mjs      # 14 项自检：计数 / 编号唯一 / 资产齐全 / 官方原文 / 入口联调

pnpm --filter @milktea/web db:init        # 可选：初始化 PostgreSQL 用户系统（见上文）
pnpm --filter @milktea/web dev            # 工作台（页面 + /api）：http://127.0.0.1:3000

## 从 GitHub 构建可安装包

仓库遵循 handraw-style 的约定：**源码进 git，产物不进**（`dist/` 被 .gitignore）。clone 后两条命令重建全部产物：

```bash
git clone https://github.com/027xiguapi/ai-image-prompt-skills.git && cd ai-image-prompt-skills
pnpm install
pnpm audit:release      # 发布前审计：本机路径 / 私钥 / token / 视频混入（退出码 2 = 有问题）
pnpm build:all          # 一键构建：三域 skill + MCP bundle + library + workflows + 3 个 verify
pnpm build:workbuddy    # 打 WorkBuddy 轻量包：dist/milktea-workbuddy-v0.4.0.zip（约 63 MB）
```

`build:workbuddy` 产出的 zip 含 12 个 SKILL.md、自包含 MCP bundle、配置模板与安装说明，**不含源码与 node_modules**。把 zip 发给 WorkBuddy 说「帮我把这个 skill 包装到 WorkBuddy」即可自动安装；手动步骤见包内 README 与 [`docs/01-接入指南.md`](docs/01-接入指南.md) §3.5。

也可以让 Agent 直接读仓库安装：把本仓库地址发给它，让它跑 `pnpm build:all` 后把 `dist/skill-*` 复制到 `~/.workbuddy-ai/skills/`、把 `.mcp.json.example` 写到 `~/.workbuddy-ai/mcp.json`（旧版客户端读的是 `~/.workbuddy/`，两个目录并存时以会话实际读取的为准，规则见下节）。

> 前提：Node ≥ 22.18。MCP 的本地图像动作（压缩 / 放大 / OCR）另需 `npm i sharp tesseract.js`；其余工具与编排不依赖。

## Skill 运行规则

上一节讲**怎么产出**，这一节讲**装好之后怎么跑、坏了怎么查**。

### 落地位置

| 层级 | 路径 | 生效范围 | 何时用 |
|---|---|---|---|
| 用户级 | `~/.workbuddy-ai/skills/<包名>/` | 所有工作区、所有会话 | 日常使用 |
| 项目级 | `<工作区>/.workbuddy-ai/skills/<包名>/` | 仅该工作区 | 改 skill 时边改边验 |

- 旧版客户端读 `~/.workbuddy/skills/`，当前版本读 `~/.workbuddy-ai/skills/`。两个目录可能同时存在，**以会话实际扫描的那个为准**；装完在 skill 列表里看不到，先查这一条。
- 包的形态：目录下必须有带 `name` / `description` frontmatter 的 `SKILL.md`；`bin/compose.mjs` 是只读入口；`references/` 是按需查表。没有 `SKILL.md` 的目录（如 `_shared`）不会被当成 skill，但 workflow 包靠它的相对路径解析契约，不能省。

### 触发方式

skill 不是命令，**靠 `description` 与用户话语匹配后按需加载**：

| 用户说 | 命中 |
|---|---|
| 「把这张照片做成治愈绘本风头像」 | `milktea-image` |
| 「帮我做个秋季新品海报方案」 | `poster-prompt-generator` |
| 「图库里有哪些竖版海报版式」 | `milktea-library` |
| 「B-02 是什么组合」 | `milktea-image`（编号直调） |

不提 milktea、也不出现海报 / 封面 / 表情包这类关键词时，模型很可能自己写提示词，绕开整个框架。

### 用户怎么说：不用记编号

每个 SKILL.md 都带一张「开口就这么说」的对照表，照着说一句就能走对动作；技能面板里还会列 3～4 条示例问题，点一下直接发出去。几句现成的：

| 用户说 | 命中 |
|---|---|
| 把这张自拍做成治愈绘本风的方头像 | `milktea-image` · `B-01` |
| 把这批图统一压到 200KB 以内 | `milktea-image` · `A-008` |
| 挑几个秋天奶茶海报的模板给我看 | `milktea-library` · `bin/pick.mjs` |
| 这份讲解稿做成竖屏白板视频，带配音字幕 | `whiteboard-teacher-video` · `VB-04` |
| 这张人像改成伦勃朗光，保留人物和构图 | `ai-lighting-director` |

说得模糊也没关系：skill 会把候选按序号列成菜单（`1.` `2.` `3.`），回个数字就行，
不用报编号、也不用手动翻 `references/`。交付完还会附一句「下一步可以这么说」。

图库包的挑模板入口（本地只读，不联网）：

```bash
node ~/.workbuddy-ai/skills/milktea-library/bin/pick.mjs --q "秋天 奶茶 海报" --limit 5
node ~/.workbuddy-ai/skills/milktea-library/bin/pick.mjs --kind layout --q "社媒卡" --aspect 3:4
```

口语同义词（头像 → 人像、表情包 → 贴纸、商品 → 产品图）和画幅词（竖版 / 方图 / 横版）都能认，
输出就是能直接转述给用户的候选菜单。

### 两层编号，不要混

| 层 | 例子 | 认它的地方 |
|---|---|---|
| 图库编号 | `CS-0716` `MG-004` `SC-001` | 只用来查 `entries/<CODE>.md` |
| 编排编号 | `A-002` `S-012` `SP-01` `C-01` `B-03` | `bin/compose.mjs build` |

图库编号必须先换成 `actionId + specId` 再进 `build`；把 `CS-0716` 直接塞进去会被拒。

### 编排与执行是两件事

```
用户话语 → SKILL.md（选号）→ bin/compose.mjs（校验 + 渲染 payload）→ 执行器（出图 / 出片 / 出声）
```

- `bin/compose.mjs` **只编排**：不联网、不写盘、不发请求，产物是 `positive` / `negative` / `params`。
- 执行交给宿主：接 MCP 用 `milktea_run`，或回仓库跑 `cli.ts run`。
- 宿主的 `milktea_run` 没连上时，payload 里的 `negative_prompt` / `strength` / `target` 不会被消费 —— 图可能照样出得来，但不是按框架语义出的。**这是判断「有没有真跑通」的关键**，也是排查「装了却不执行」的第一嫌疑。

### 入口命令

```bash
S=~/.workbuddy-ai/skills/milktea-image
node "$S/bin/compose.mjs" --version                      # 版本 + 构建指纹
node "$S/bin/compose.mjs" validate                       # catalog 结构与引用
node "$S/bin/compose.mjs" list --domain image            # 动作与预设包
node "$S/bin/compose.mjs" build "B-02 | 秋季新品" --ref ./photo.jpg
node "$S/bin/compose.mjs" search "把照片做成小红书封面"     # 自然语言检索候选组合
```

### 四条硬规矩

1. payload 一律取入口输出，不手拼 `positive` / `params`。
2. 入口返回 `ok:false` 时把 `errors` 原样交给用户，不改编号重试后当作成功。
3. 不编造编号；表里没有就查 `references/`，或退回自然语言检索让用户选。
4. 动作不允许风格时（`A-004` 抠图、`A-010` 转码）不要硬塞 `S-xx`。

### 生效与更新

| 变更 | 生效条件 |
|---|---|
| 新增 / 替换 skill 目录 | 重启会话（启动时扫描） |
| 新增 MCP server | 重启客户端 + 在连接器页点「信任」 |
| 改了仓库源码 | `pnpm build:all` 后重新复制 `dist/skill-*` 到 skills 目录，再重启会话 |

### 排障对照

| 现象 | 原因 | 处理 |
|---|---|---|
| skill 列表里没有 | 装到了旧路径 | 挪到 `~/.workbuddy-ai/skills/` |
| 只出编号不出图 | 没有执行器 | 接 MCP 或跑 `cli.ts run` |
| `REFERENCE_REQUIRED` | `B-01` / `B-03` 是图生图 | 补 `--ref` |
| `A-011` OCR 失败 | 缺 `tesseract.js` | `pnpm add -w tesseract.js` |
| 图出来了但参数没生效 | MCP 未信任，宿主直出 | 点信任后重跑 |

# MCP（stdio）：所有支持 MCP 的客户端都用这一个入口
node packages/adapter-mcp/bin/milktea-mcp.mjs --help    # 打印可复制的 command / args / env
node packages/adapter-mcp/bin/milktea-mcp.mjs           # 直接起服务（stdout 只有 JSON-RPC）

pwsh -File .\pack.ps1           # 打包成 dist/milktea-<版本>.zip（排除 node_modules / out / dist）
```

## 分层

```
接入层     Agent 对话 / 小程序 / 批量脚本 / CLI / MCP
网关层     gateway：域注册、按编号识别域、跨域检索、compose / run
领域层     domain-image / domain-video / domain-audio：前缀 + catalog + builder
内核层     kernel：Resolver → RuleEngine → ProcessorChain → Builder → Executor
          + assets（画廊）/ capabilities（能力表）/ timeline（帧计划）/ ops（原子编辑）/ canvas / secrets
工作室层   studio：画廊、快照、重放式撤销、时间轴编排、清单导出
执行层     local（sharp + tesseract）/ dsh-images / sd / flux / midjourney / preprocess / seedance / kling / comfyui / tts / mock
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
                      / assets / capabilities / timeline / ops / canvas / secrets
    src/executors/    mock / http（openai-images, generic）/ router
  domain-image/       图片域：catalog + sd / flux / midjourney / dsh-images / preprocess / local
  domain-video/       视频域：catalog + local-video / seedance / kling / comfyui / generic-video / video-edit / ffmpeg
  executor-video/     本机白板讲解执行器：storyboard（分镜）/ layout（排版）/ frame（逐笔）/ program（程序动画）/ tts / encode
    test/             video.test.ts（8）
  domain-audio/       音频域：catalog(voices/) + tts / music / audio-proc
  executor-local/     本机图像执行器：sharp（压缩/尺寸/格式/放大/抠图/原子编辑）+ tesseract.js（OCR）
    test/             local.test.ts（13）
  studio/             工作室门面：画廊 / 快照 / 重放式撤销 / 时间轴 / 清单
    test/             studio.test.ts（13）
  gateway/            域注册、识别、跨域检索、CLI
    test/             compose.test.ts（26）+ run.test.ts（10）+ v04.test.ts（4）+ demo.ts
  adapter-skill/      形态 A：导出 SKILL 包
  adapter-openclaw/   形态 B：OpenClaw 轻插件（注入式，无 SDK 依赖）
  adapter-cordis-dsh/ 形态 C：DSH 桥接（复用 dsh-images 执行）
  adapter-mcp/        形态 D：MCP stdio server
    bin/              标准入口 milktea-mcp.mjs（对齐 cwd + 加载 server.ts，各客户端共用）
    src/server.ts     协议实现：9 个工具 + resources + 协议协商
    test/             mcp.test.ts（17 条协议）+ launcher.test.ts（5 条启动路径）
  web/                工作台（Next.js 全栈）：页面 + /api 接口同一进程
    app/              App Router 页面：画廊 / 图库 / 工具 / 画布 / 时间轴 / 快照 / 能力表
    app/api/[...path] 全部 API 的 Route Handler
    lib/server/api.ts 接口内核（handleApi：Request → Response）
docs/
  00-架构设计.md       完整方案与取舍（v0.1 起）
  01-接入指南.md       各 Agent 的接入步骤
  02-数据规约.md       字段表、编号规范、新增流程
  03-术语与编号表.md    一页速查：A/B/C 三层、各前缀条数、入口分工
  04-三域架构.md        三域拆分：结构、路由、扩展步骤、与 v0.1 差异
  05-本地图像工具.md     压缩 / 尺寸 / 格式 / 放大 / 抠图 / OCR 的实现与取舍
  06-v0.4-三项目融合.md  画廊 / 能力表 / 时间轴 / 原子编辑 / 画布 / 凭据的融合设计
  07-参考图库.md        类型参考图：数据契约、编号映射、接口与边界
  08-提示词模板库.md    九类 191 条模板：数据结构、改编原则、许可与接口
  09-案例图库.md        上游案例样张：来源、分类与接口
  10-Next工作台.md      前后端同进程：结构、路由、迁移映射、打包要点
  11-图库Skill.md       2040 条资产打成 SKILL 包：编号分层、索引分家、与上游差异
  12-A层-schema扩列方案.md  A 层缺口：风格库 / 主题色 / 激活矩阵的扩展设计
  13-2040图库全量可操作方案.md  2040 条按编号进内核的条目模型与分期
  14-B层工作流复刻映射.md  handraw-style 15 个 skill 到 A/B/C 三层的映射与留桩
scripts/                build-skill-bundle.mjs（打只读 bundle）/ verify-skill.mjs（包验收）/ verify-workflows.mjs（工作流包验收）/ 图库与样本构建脚本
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
| Codex / WorkBuddy | SKILL 包（三份，各带 bin/compose.mjs） | 放进 skills 目录即用：SKILL.md 管选号，包内只读入口管校验与渲染，不依赖仓库 |
| Claude Code / Codex / Cursor | MCP（stdio） | `.mcp.json` 或 `~/.codex/config.toml` 指向 `packages/adapter-mcp/bin/milktea-mcp.mjs` |
| 千文 | MCP + 知识库 | 无 SKILL 契约加载器，走 MCP 或 RAG 降级 |
| 豆包（豆包工作客户端） | 自定义连接器 + MCP（STDIO） | 客户端左侧「插件·技能·伙伴」→ 插件 → + 添加 → 新建自定义连接器，传输类型选 STDIO，命令 `node`、参数填 `packages/adapter-mcp/src/server.ts` 绝对路径；只在本地电脑任务可用 |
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
- `apiKey` 支持 `env:VAR` / `file:./secrets.json#key`，取不到直接报错，不会拿空密钥发请求，日志里输出脱敏值（`sk-******jkl`）；
- mock 永远排最后，只做兜底，产出按媒体类型不同的 SVG 卡片（图片卡片 / 视频帧条 / 音频波形）。

## 许可

自有代码采用 [PolyForm Noncommercial License 1.0.0](LICENSE)：个人可以自由学习、研究、自用、修改、非商业性地分享；**禁止任何商业用途**，包括公司内部生产使用、付费产品或服务、SaaS 托管、接单交付、商业培训等。完整条款以 [`LICENSE`](LICENSE) 为准，商业授权请通过仓库 Issue 或官网联系作者。

`references/` 下的版式参考图、案例样张与提示词模板来自各自上游仓库，**不适用本许可**，沿用原仓库许可（MIT / Apache-2.0 / CC BY 4.0 / CC0 等，见 [`docs/07-参考图库.md`](docs/07-参考图库.md)、[`docs/08-提示词模板库.md`](docs/08-提示词模板库.md)、[`docs/09-案例图库.md`](docs/09-案例图库.md) 与 `references/README.md`），再分发时仍需遵守原条款。

## 状态

| 模块 | 状态 |
|---|---|
| kernel：类型 / 加载校验 / 解析 / 规则 / 流水线 / 检索 / 编排 | 可用 |
| domain-image：11 动作 / 13 风格 / 5 规格 / 8 参数 / 6 约束 / 3 包 | 可用（7 个动作走本机执行器） |
| domain-video：9 动作 / 13 风格 / 7 规格 / 12 参数 / 7 约束 / 7 包 | 可用（VA-009 本机出片，其余映射 + mock） |
| domain-audio：6 动作 / 6 音色 / 4 规格 / 3 参数 / 4 约束 / 3 包 | 可用（映射 + mock，未接真实 Provider） |
| executor-local：压缩 / 改尺寸 / 转格式 / 放大 / 抠图 / OCR / 原子编辑 | 可用（sharp + tesseract，离线跑通） |
| executor-video：白板讲解片（逐笔 / 双岛 / 多幕 / 程序动画） | 可用（sharp 绘帧 + edge-tts + ffmpeg，20 秒出 32 秒片） |
| kernel v0.4：资产仓 / 能力表 / 时间轴 / 原子编辑 / 画布 / 凭据 | 可用（33 条新测试覆盖） |
| studio：画廊 / 快照 / 重放式撤销 / 序列编排 / 清单 | 可用 |
| 执行层：mock / http / router / 配置 | 可用 |
| gateway + CLI + 88 条测试 | 可用 |
| web（Next.js 全栈）/ adapter-mcp / adapter-skill | 可用（页面 + /api 同进程，10 条路由构建通过；MCP 9 工具 + 22 条测试，stdlib 子进程实测） |
| 前端工作台（Next.js：画廊 / 图库（参考图+模板+案例）/ 工具 / 画布 / 时间轴 / 快照 / 能力表） | 可用（浏览器实测） |
| 类型参考图库（170 个版式类型全量 + manifest + `/references` 接口） | 可用，署名保留 |
| 提示词模板库（九类 191 条 + `/templates` 接口） | 可用，署名保留 |
| adapter-openclaw / adapter-cordis-dsh | 可用，单测通过，待宿主联调 |
| 真 ComfyUI 联调 / 跨域串联（先出图再动起来） | 未开始 |
| 抠图走 ML（`@imgly/background-removal-node` 未装成，当前只有纯色泛洪） | 待定 |

详细设计见 [`docs/00-架构设计.md`](docs/00-架构设计.md)、[`docs/04-三域架构.md`](docs/04-三域架构.md)、[`docs/05-本地图像工具.md`](docs/05-本地图像工具.md)、[`docs/06-v0.4-三项目融合.md`](docs/06-v0.4-三项目融合.md)、[`docs/07-参考图库.md`](docs/07-参考图库.md) 与 [`docs/10-Next工作台.md`](docs/10-Next工作台.md)。
