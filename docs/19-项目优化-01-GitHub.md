# 19 · 项目优化 01：GitHub（仓库 + README + demo 墙）

> 目标：从搜索、转发或 awesome-list 点进来的人——**3 秒知道是什么，30 秒看到长什么样，3 分钟跑起来**。
> 基线（2026-12-03）：`027xiguapi/ai-image-prompt-skills`，2 star / 0 fork / 0 watch，76 commits，0 tag、0 release，README 583 行 / 41 KB / 46 个二级标题，仓库图片资产只有 1 张 999 KB 的 `demo.gif`。

## 一、体检结论

| 项 | 现状 | 判断 |
|---|---|---|
| About 文案 | 已有，含「1870 / 170 / 1679」三个数字 | 可用。开头是品牌名，价值主张在第 2 个逗号之后，搜索结果里只剩半句 |
| Topics | 已设 10 个（agent-skills / text-to-image / naichaquan …） | 缺 `mcp-server`、`comfyui`、`seedance`、`openai-api`、`nextjs` 等实际能带来搜索的词 |
| Social preview | 未确认，大概率是 GitHub 默认灰图 | 转发到微信 / X / V2EX 时没有封面，这是当前性价比最高的一处 |
| Releases | 0 tag、0 release | 安装脚本从 WorkBuddy 发布包拉取，但仓库本身没有可下载的「成品」，也没有版本锚点 |
| README | 583 行，330 行是配置手册（对象存储 / Postgres / 积分 / 支付 / Skill 规则 / 目录树） | 能读，但首屏之后是说明书，不是作品集 |
| demo 墙 | 只有 1 个 999 KB、1000×558 的 GIF | 首屏慢（4G 下约 3 s），且只展示了一个视角，撑不起「2040 条图库 + 7 个页面」 |
| 仓库治理 | 无 `.github`（无 CI / issue 模板 / PR 模板 / SECURITY） | 访客只能看，不能验证也不能参与；外部提 issue 没有结构 |
| 许可 | PolyForm Noncommercial 1.0.0，README 末尾一句话 | 与「开源免费」的默认预期错位，会在 issue 里反复解释 |

三句话总结：

1. **内容不缺，缺证据。** 项目有 2040 条图库、11 个 Provider、7 个页面、白板讲解片闭环，但 README 里没有一个能一眼看懂的作品墙。
2. **首屏太重。** 999 KB GIF + QQ 群二维码 + 品牌声明占了前 20 行，第一句价值主张在第 6 行才出现。
3. **仓库没有「可参与的痕迹」。** 0 release、0 CI、0 模板，访客既没法确认它跑得起来，也没法贡献。

## 二、仓库层（Repo）

| # | 动作 | 具体做法 | 验收 |
|---|---|---|---|
| 1 | Description 重写 | 把「是什么 → 能干什么 → 支持谁」压在 160 字符内 | 搜索结果不截断，含 `Skill`、`MCP`、`提示词模板` 三个搜索词 |
| 2 | Topics 补到 18 个 | 加 `mcp-server`、`comfyui`、`seedance`、`openai-api`、`nextjs`、`aigc`、`image-editing`、`prompt-templates` | Topics 页面能搜到，且与 README 关键词一致 |
| 3 | Social preview | 1280×640 PNG，≤1 MB：米白底 + 砖红主色 + 一句话 + 6 宫格缩略 | 贴到微信 / X 有封面，标题可读 |
| 4 | Release v0.4.0 | tag + release notes（照 `docs/CHANGELOG.md`）+ 两个产物：Skill 包 zip、MCP bundle zip | Releases 页有可下载文件；安装脚本的说明指向 release 而不是 raw 分支 |
| 5 | Pages | 用 `docs/demo/` 做独立 demo 墙站点（Settings → Pages → `/docs`） | README 顶部「在线 Demo」按钮可点，落地页首屏就是墙 |
| 6 | Discussions | 打开 Discussions，建 `Show and tell` 分类 | 有地方放用户出的图，仓库从「只读文档」变成「作品池」 |
| 7 | 分支保护 | `main` 要求 CI 通过 + 禁止直推 | 后续任何 PR 都能自动验证 |
| 8 | Pinned issue | 一条 `Roadmap / 路线图`，列 v0.5 的三件事 | 访客知道下一步，issue 不散落 |

Description 建议文案（可直接粘）：

```
把 1870 条提示词模板 / 170 个版式 / 1679 张案例装进 Claude Code、Codex、WorkBuddy 与 MCP：
选编号 → 校验 → 编译成模型请求体，图片 / 视频 / 音频共用一套内核。
```

Topics 建议：`agent-skills`、`ai-image-generation`、`ai-video-generation`、`claude-skills`、`codex-skills`、`image-to-image`、`text-to-image`、`image-editing`、`prompt-engineering`、`prompt-library`、`prompt-templates`、`mcp-server`、`comfyui`、`seedance`、`openai-api`、`nextjs`、`aigc`、`naichaquan`。

## 三、README 层

**结构问题**：583 行里约 330 行是「装好之后才需要」的配置细节——对象存储 20 行、Postgres 用户管理 13 行、积分钱包 6 行、白板讲解片 55 行、Skill 运行规则 92 行、目录树 70 行、执行器配置 27 行。这些对第一次来的人是噪音，对老用户又藏在第 300 行。拆到 `docs/`，README 留指针。

**三层信息结构**：

| 层 | 行位 | 必须出现 |
|---|---|---|
| 3 秒层 | 1–25 | 一句话定位 + hero 动图 + 2 条命令 + 4 个徽章 + 「它长什么样 ↓」 |
| 30 秒层 | 26–90 | demo 墙 6 格 + 解决的两个问题 + 「为什么不让模型自由写提示词」 |
| 3 分钟层 | 91–220 | 快速开始 / 三个域 / 目录 / 分发矩阵 / 一个真实例子 / 许可 / 文档索引 |

**拆分对照表**：

| README 现节 | 行数 | 去处 | README 留 |
|---|---|---|---|
| 对象存储（七牛云） | 20 | `docs/17-对象存储.md` | 2 行 + 链接 |
| PostgreSQL 用户管理 | 13 | `docs/15-QQ登录与积分.md`、`packages/web/README.md` | 2 行 + 链接 |
| PostgreSQL 积分钱包 | 6 | `docs/16-充值支付接入.md` | 2 行 + 链接 |
| 图库（三类合一） | 20 | `docs/07/08/09` 已有 | 5 行 + 1 格 demo 图 |
| 二次创作 | 12 | 保留 | 6 行（核心卖点，配对比图） |
| 白板讲解片 | 55 | 新建 `docs/20-白板讲解片.md` | 8 行 + 1 格 demo 图 |
| Skill 运行规则 | 92 | `docs/01-接入指南.md` | 6 行 + 链接 |
| 分层 + 目录 | 70 | 目录精简贴 `docs/00-架构设计.md` | 20 行 |
| 一个真实例子 | 35 | 保留 | 全文（这是最好的 demo，比任何截图都硬） |
| 分发矩阵 | 11 | 保留 | 全文（表格） |
| 执行器配置 | 27 | `docs/01-接入指南.md` | 3 行 + 链接 |

目标：**≤ 220 行，二级标题 ≤ 12 个**，首屏 25 行内同时出现 hero、两条命令、demo 墙入口。

**首屏骨架**（可直接替换现有 1–34 行）：

```markdown
# 奶茶圈 · MilkTea

[![License](https://img.shields.io/badge/license-PolyForm%20NC%201.0.0-brick)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.18-9e9e9e)](package.json)
[![CI](https://github.com/027xiguapi/ai-image-prompt-skills/actions/workflows/ci.yml/badge.svg)](https://github.com/027xiguapi/ai-image-prompt-skills/actions)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brick)](CONTRIBUTING.md)

**不让模型自由写提示词，改成「选编号 → 校验 → 编译成模型请求体」。**
1870 条提示词模板、170 个版式、1679 张案例样张，一套内核分发到 SKILL 包 / MCP Server / 工作台页面，图片 / 视频 / 音频共用。

![奶茶圈工作台](docs/assets/hero.webp)

```bash
# 装 Skill 包（12 个 skill + MCP 入口，幂等）
curl -fsSL https://raw.githubusercontent.com/027xiguapi/ai-image-prompt-skills/main/scripts/install.mjs | node

# 拉起工作台（页面 + /api 同进程）
git clone https://github.com/027xiguapi/ai-image-prompt-skills.git && cd ai-image-prompt-skills \
  && pnpm install && pnpm --filter @milktea/web dev
```

[官网](https://naichaquan.com/) · [在线 Demo](https://027xiguapi.github.io/ai-image-prompt-skills/) · [它长什么样 ↓](#它长什么样) · [English](docs/README_EN.md)
```

**英文版同步**：`docs/README_EN.md` 现在 146 行，首屏同样没有墙。它是投递 awesome-list、HN、Reddit 的门面，必须和中文版同一套骨架（hero + 两条命令 + 6 格墙），否则投递过去的第一印象仍然是一篇长文。

## 四、Demo 墙

**定义**：6 格，每格 = 一张 16:10 截图 + 一句 ≤20 字说明 + 一个可点链接。不接受纯文字，不接受只有一张 GIF。

**位置**：README 30 秒层，紧跟首屏之后，标题 `## 它长什么样`；`docs/demo/index.html` 作为独立落地页（Pages）。

**拍摄清单**（按「最能证明这个项目独特」排序）：

| # | 画面 | 一句话说明 | 证明什么 |
|---|---|---|---|
| 1 | 图库 2040 网格 + 两层 chip | 「170 版式 + 191 模板 + 1679 样张，一个网格里筛」 | 内容体量 |
| 2 | 创作台（参数收起状态） | 「一句话配版式 / 画风 / 主色，参数默认收起」 | 不是让模型裸写提示词 |
| 3 | 二次创作前后对比（左右拼图） | 「左边继承版式，右边上传你的产品」 | 最实用的场景，转化最高 |
| 4 | 画布 + 一键转时间轴 | 「画布转帧计划，镜头逐条可编」 | 视频侧的深度 |
| 5 | 白板讲解片成片截图 | 「VA-009 本机出片，不接模型也能跑」 | 无 Key 也能有结果 |
| 6 | Claude Code / 终端里一句话出图 | 「在 Claude Code 里说一句编号，图就出来了」 | 跨 Agent 分发 |

**素材规格**：

- 截图 1270×760（16:10），导出后统一 1600×960、WebP q=80，**单张 ≤150 KB**；
- 命名 `docs/assets/demos/01-gallery.webp` … `06-claude-code.webp`，alt 写功能名（兼顾 SEO 与无障碍）；
- hero：把现有 999 KB / 1000×558 的 `demo.gif` 压到 **≤350 KB**（720×402、12 fps、减帧），或拆成两段各 ≤180 KB 的短动图，首屏只放 1 个；
- 窄屏：墙用 markdown 2×3 表格，不要用 HTML 网格（GitHub 移动端会挤成一列错位）。

**可直接粘的墙**：

```markdown
## 它长什么样

| | |
|---|---|
| ![图库](docs/assets/demos/01-gallery.webp)<br>**2040 条图库**：170 版式 / 191 模板 / 1679 样张，两层 chip 加搜索 | ![创作台](docs/assets/demos/02-create.webp)<br>**创作台**：一句话配版式、画风、主色，参数默认收起 |
| ![二次创作](docs/assets/demos/03-remix.webp)<br>**二次创作**：左边继承版式，右边换成你的产品 | ![画布](docs/assets/demos/04-canvas.webp)<br>**画布 → 时间轴**：镜头逐条可编，编译成帧计划 |
| ![白板片](docs/assets/demos/05-whiteboard.webp)<br>**白板讲解片**：`VA-009` 本机出片，不接模型也能跑 | ![Claude Code](docs/assets/demos/06-claude-code.webp)<br>**跨 Agent**：Claude Code 里说一句编号就出图 |

[看在线 Demo →](https://027xiguapi.github.io/ai-image-prompt-skills/)
```

**验收**：README 前 60 行的图片负载 ≤ 600 KB、4G 下 2 s 内出图；每格 ≤150 KB；每格有说明 + 链接；任一格点进去 1 跳到达对应页面。

## 五、仓库治理（`.github` 最小集）

7 个文件 + 2 个 workflow，一天可落：

| 文件 | 作用 | 关键内容 |
|---|---|---|
| `workflows/ci.yml` | 双平台验证 | ubuntu + windows 矩阵，pnpm 11.7、node 22.18，`install --frozen-lockfile` → `pnpm test` → `pnpm build:all`，缓存 pnpm store |
| `workflows/release.yml` | tag 即发布 | `v*` 触发，跑 `build:skill` + `build:mcp`，上传两个 zip 到 release |
| `ISSUE_TEMPLATE/bug_report.yml` | 结构化报错 | 必填「你用的是哪个入口：Claude Code / Codex / WorkBuddy / MCP / 工作台」+ 版本 + 复现命令 + 日志 |
| `ISSUE_TEMPLATE/feature_request.yml` | 需求分诊 | 归属域（图片 / 视频 / 音频 / 内核 / 工作台） |
| `pull_request_template.md` | 改动自检 | 改了哪层（kernel / gateway / executor / web）+ 是否跑过 `pnpm test` + 是否影响编号表 |
| `SECURITY.md` | 凭据与漏洞 | 密钥只从 env / keychain 读，禁止写进 config；上报邮箱与响应时限 |
| `CONTRIBUTING.md` | 三条贡献路径 | 加版式（`references/manifest.json`）、加模板、加 Provider（`kernel/capabilities.ts`），各自链到 `docs/07`、`docs/08`、`docs/01` |

`ci.yml` 起点：

```yaml
name: ci
on:
  push: { branches: [main] }
  pull_request:
jobs:
  test:
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 11.7.0 }
      - uses: actions/setup-node@v4
        with: { node-version: 22.18, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm test
```

## 六、许可预期管理

现状：`PolyForm Noncommercial 1.0.0`，README 只在第 555 行用一句话说明。项目一旦进 awesome-list，就会被按「开源项目」对待，NC 会持续在 fork、分发、商用咨询上消耗沟通成本。

三条路，需要你拍板：

| 方案 | 做法 | 代价 | 适合 |
|---|---|---|---|
| A（建议先做） | 保持 NC，README 顶部徽章明示 + Discussions 置顶 FAQ「个人使用免费 / 商用来信」 | 半天 | 保住素材许可安全（1679 张来自上游仓库，有传染风险） |
| B | 代码 Apache-2.0、素材 CC BY-NC 双许可 | 1 天，需逐源核对上游许可 | 想同时要「代码开源」的名声与素材保护 |
| C | 全量 MIT / Apache-2.0 | 素材许可风险，需替换或剔除部分样张 | 30 天后 star < 50、要冲量时再评估 |

## 七、排期（按收益密度排序）

| 批次 | 工时 | 内容 |
|---|---|---|
| 1 | 半天 | Description + Topics + Social preview + README 首屏重写（hero 压缩 + 先上 3 格墙） |
| 2 | 1 天 | 补齐 6 格墙 + `docs/demo` 落地页 + Pages + Release v0.4.0 + 徽章 |
| 3 | 1 天 | README 拆到 `docs/`（583 → ≤220）+ 英文版同步 + `.github` 全套 + CI 绿 |
| 4 | 半天 | Roadmap pinned issue + 投递（awesome-list PR、V2EX、即刻、公众号） |

## 八、30 天验收指标

| 指标 | 现在 | 目标 |
|---|---|---|
| README 首屏图片负载 | 999 KB | ≤350 KB |
| README 行数 / 二级标题 | 583 / 46 | ≤220 / ≤12 |
| demo 墙 | 0（只有 1 个 GIF） | 6 格，每格 ≤150 KB 可点 |
| Release | 0 | ≥1 个带产物的 tag |
| CI | 无 | ubuntu + windows 双绿，`main` 受保护 |
| star / fork | 2 / 0 | ≥50 / ≥8 |
| 外部 issue | 0 | ≥3（内容有效性的代理指标） |
| 官网 ↔ 仓库互链 | 仅 README 指官网 | 官网顶栏加 GitHub 按钮，双向 |

> 本文只定义动作与验收，不改代码。批次 1 的首屏骨架与 demo 墙代码块可直接替换，不需要再改写。
