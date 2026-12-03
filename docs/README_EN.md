# Milk Tea Circle

[中文](../README.md) · **English**

> The public brand is **Milk Tea Circle** (奶茶圈). The GitHub repository is `ai-image-prompt-skills`. Engine and code identifiers are unified as `milktea` (`@milktea/*` packages, `milktea.config.json`, MCP / SKILL package names), decoupled from the brand and repository name so that `import "@milktea/kernel"` is never affected by renaming.

**A cross-agent structured media orchestration framework**: three domain modules (image / video / audio) on top of one shared kernel.

Built on the numbering conventions of [handraw-style](https://github.com/yang0/handraw-style), the execution and gallery of [dsh-images](https://github.com/kadaliao/dsh-images), and the timeline and canvas of [dsh-drawai](https://github.com/fourzkw/dsh-drawai).

**In one sentence**: instead of letting the model free-write prompts, select IDs → validate → compile into a model request body. One kernel, distributed to SKILL packages / OpenClaw plugins / DSH Cordis bridge / MCP Server / the web workbench.

![Milk Tea Circle workbench demo](assets/demo.gif)

## Install in one command

Pick the one you need:

```bash
# 1) Install the WorkBuddy skill bundle (12 skills + MCP entry) — one command
curl -fsSL https://raw.githubusercontent.com/027xiguapi/ai-image-prompt-skills/main/scripts/install.mjs | node

# 2) Clone and start the full workbench (pages + /api in one process) — one command
git clone https://github.com/027xiguapi/ai-image-prompt-skills.git && cd ai-image-prompt-skills && pnpm install && pnpm --filter @milktea/web dev
```

The installer is idempotent: it downloads the latest WorkBuddy release, copies every skill into `~/.workbuddy-ai/skills/`, installs the MCP bundle and merges the `milktea` entry into `~/.workbuddy-ai/mcp.json` without touching other servers. If you prefer doing it by hand, see [Manual setup](#manual-setup) and [docs/01-接入指南.md](01-接入指南.md).

> Requires Node.js ≥ 22.18. Some local image actions additionally need `sharp` and `tesseract.js`.

## The two problems it solves

| Reference project | Strength | Gap | How Milk Tea Circle handles it |
| --- | --- | --- | --- |
| handraw-style | Structured IDs, cross-agent, add styles with zero code | Free-text output that models rewrite; no combo validation; no execution layer | A `SemanticInstruction` AST + RuleEngine + Builder — prompts are rendered by code, not by the model |
| dsh-images | Real image generation: multiple providers, credentials, attachments, gallery | Tied to DSH; flat-text recipes; business logic embedded in plugins | Orchestration extracted into a zero-dependency kernel; execution pushed to pluggable executors; DSH side reuses dsh-images |

## What it can do

| Domain | ID prefixes | Actions | Default target |
| --- | --- | --- | --- |
| Image | `A-` `S-` `SP-` `P-` `K-` `B-` | 11 | `dsh-images` / `local` |
| Video | `VA-` `VS-` `VSP-` `VP-` `VK-` `VB-` | 9 | `local-video` / `seedance` / `comfyui` |
| Audio | `AU-` `AV-` `ASP-` `AP-` `AK-` `AB-` | 6 | `tts` |

Seven image actions (compress, resize, convert, upscale, cutout, crop/color, OCR) run on a **local executor** — no network, no cost, no model. The video domain also ships a **whiteboard explainer** route that draws frames with code and synthesizes speech locally: zero image-generation cost, pixel-identical re-renders.

### A 2,040-asset visual library

- **170** layout references (social cards, infographics, comic panels, IP design, e-commerce)
- **191** prompt templates across nine categories
- **1,679** case samples with upstream prompts, sources and licences

Every asset has a stable ID. Browse them in the [gallery](../packages/web) workbench, or use the bundled `pick.mjs` entry from the skill package. Open any template's own shareable page at `/templates/<CODE>`.

### One kernel, many runtimes

`compose()` only produces a payload — no network, no disk writes, no requests. Executors are pluggable, so the same semantics work everywhere:

- **Agent chat**: install the SKILL package and just speak — "turn this selfie into a healing storybook-style square avatar".
- **MCP**: one stdio server for Claude Code / Cursor / any MCP client.
- **Web workbench**: gallery, library, creation studio, tools, canvas, timeline, snapshots, capabilities.
- **Your own app**: import the gateway directly; the frontend only picks IDs.

The workbench also includes PostgreSQL accounts (roles, sessions, audit) and a credit wallet: 100 credits on signup, per-action charging, credit packages, an aggregate payment gateway (with a mock fallback for local development), and an admin panel.

## Manual setup

```bash
git clone https://github.com/027xiguapi/ai-image-prompt-skills.git
cd ai-image-prompt-skills
pnpm install
pnpm test

pnpm --filter @milktea/web db:init       # optional: PostgreSQL accounts + credits
pnpm --filter @milktea/web dev           # http://localhost:3000
```

To rebuild every distributable from source (source is in git; `dist/` is not):

```bash
pnpm build:all          # three skill packs + MCP bundle + library + workflows + verifies
pnpm build:workbuddy    # one-click WorkBuddy zip (~63 MB, no source / node_modules)
```

## Distribution matrix

| Runtime | Recommended form |
| --- | --- |
| DSH | Cordis bridge + dsh-images |
| Codex / WorkBuddy | SKILL packages (self-contained `bin/compose.mjs`) |
| Claude Code / Codex / Cursor | MCP (stdio) |
| Qianwen | MCP + knowledge base |
| Doubao | Custom connector + MCP (STDIO) |
| Custom mini-program | gateway + HttpExecutor |

## Docs

- [Architecture](00-架构设计.md)
- [Integration guide](01-接入指南.md)
- [Data conventions](02-数据规约.md)
- [Three-domain architecture](04-三域架构.md)
- [Local image tools](05-本地图像工具.md)
- [v0.4 merge design](06-v0.4-三项目融合.md)
- [Next.js workbench](10-Next工作台.md)
- [Library SKILL](11-图库Skill.md)
- [Payment integration](16-充值支付接入.md)

## Repository layout

```
packages/
  kernel/            shared zero-dependency kernel
  domain-image/      image catalog + sd / flux / midjourney / dsh-images / local
  domain-video/      video catalog + local-video / seedance / kling / comfyui
  domain-audio/      audio catalog + tts / music / audio-proc
  executor-local/    sharp + tesseract.js image tools
  executor-video/    whiteboard explainer renderer
  studio/            gallery / snapshots / timeline / manifest
  gateway/           domain registry, routing, CLI
  adapter-skill/     SKILL package export
  adapter-openclaw/  OpenClaw lightweight plugin
  adapter-cordis-dsh/ DSH bridge
  adapter-mcp/       MCP stdio server
  web/               Next.js workbench (pages + /api in one process)
```

## Status

Working: kernel, all three domains, local image/video executors, v0.4 kernel additions, studio, gateway + CLI, web workbench, MCP server, library SKILL, PostgreSQL accounts and credits.

Not started: real ComfyUI integration and cross-domain chaining. Pending: ML-based cutout (currently a pure-colour flood fill).

## License

Original code in this repository is licensed under the [PolyForm Noncommercial License 1.0.0](../LICENSE): free for personal study, research, private use, modification and noncommercial sharing; **commercial use is not permitted**. See [`LICENSE`](../LICENSE) for the full terms.

Third-party assets under `references/` (layout references, case samples, prompt templates) keep their upstream licences (MIT / Apache-2.0 / CC BY 4.0 / CC0 and others, see `references/README.md`) and are **not** covered by this licence.

## Thanks

Built on the shoulders of [handraw-style](https://github.com/yang0/handraw-style), [dsh-images](https://github.com/kadaliao/dsh-images), [dsh-drawai](https://github.com/fourzkw/dsh-drawai), and eight open-source prompt/case collections. Their licences and author credits are preserved in each library entry and in `references/README.md`.

---

Releases and changelog: [RELEASE.md](RELEASE.md) · [CHANGELOG.md](CHANGELOG.md)
