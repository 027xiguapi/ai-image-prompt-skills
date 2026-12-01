# MediaForge

A structured media orchestration framework for AI agents — **image, video and audio domains sharing one kernel**.

Built on the numbering conventions of [handraw-style](https://github.com/yang0/handraw-style), the execution and gallery layer of [dsh-images](https://github.com/kadaliao/dsh-images), and the timeline/canvas model of [dsh-drawai](https://github.com/fourzkw/dsh-drawai).

**In one line**: stop letting models improvise prompts. Pick IDs → validate → compile into a model request body. One kernel, five delivery forms: SKILL bundle / OpenClaw plugin / DSH Cordis bridge / MCP server / standalone HTTP service.

## v0.4: merging the three projects

They are three stages of one pipeline: **contract (handraw-style) → single-image execution + gallery (dsh-images) → timeline / interaction / versions (dsh-drawai)**. v0.4 brings the two missing stages into the kernel:

| New capability | Module | Fills the gap of |
|---|---|---|
| Asset store (sha dedupe + lineage) | `kernel/assets.ts` | dsh-images gallery |
| Capability registry | `kernel/capabilities.ts` | dsh-images multi-provider / dsh-drawai sequence & canvas |
| Timeline IR (shots → frame plan) | `kernel/timeline.ts` | dsh-drawai frame sequences |
| Atomic edits + undo stack | `kernel/ops.ts` | dsh-drawai bidirectional human-AI editing |
| Canvas document (timeline interop) | `kernel/canvas.ts` | dsh-drawai interactive canvas |
| Secret resolution chain | `kernel/secrets.ts` | dsh-images credentials |
| Facade over the six | `packages/studio` | — |
| ComfyUI local animation | `domain-video` target `comfyui` + `VA-008` | dsh-drawai local loop |

Design notes: [`docs/06-v0.4-三项目融合.md`](docs/06-v0.4-三项目融合.md) (Chinese).

## Web workbench

`packages/service-http` ships a single-file, build-free page (`web/index.html`). Start the server and open `http://127.0.0.1:8787/`:

```powershell
node packages/service-http/src/server.ts
```

The UI follows the numbered-gallery look of handraw-style: warm off-white canvas, brick-red accent, each asset gets a stable code (`MF-001`, `MF-002`, ... newest first), with category filters (all / image / text / canvas / snapshot), a 1x / 2x thumbnail switch, and a click-through into the tool bench. Seven pages: **Gallery**, **Library** (reference layouts + prompt templates + upstream case thumbnails merged into one filterable grid), **Tools** (preview, local compress / resize / format / upscale / cutout / OCR, atomic edit queue with undo & redo), **Canvas** (layer list, drag, save, to-timeline), **Timeline** (edit shots, compile frame plan with issues), **Snapshots**, **Providers**.

It relies on `GET /` , `GET /asset?id=` , `GET /gallery?id=` and `POST /tools` (the server resolves the assetId to a real file and hands it to the local executor), plus the existing `/gallery` `/ops` `/timeline` `/snapshots` `/capabilities` `/canvas` endpoints.

## Type reference gallery

A **Refs** page shows one preview per layout type so you can pick by looking instead of by imagining: **all 170 types** from the upstream atlas, in five groups (social cards 24, infographics 38, comic storyboards 71, IP design 13, e-commerce 24). Each card carries `code + aspect + suggested action + suggested spec`, and opening one reveals the layout description, keywords, and a copy-ready `build` command.

Layout types and preview images come from [handraw-style](https://github.com/yang0/handraw-style) by yang0, reused under its licence with attribution preserved — see [`references/README.md`](references/README.md) and [`docs/07-参考图库.md`](docs/07-参考图库.md).

Endpoints: `GET /references` (manifest) and `GET /refs/<file>` (preview images, path-guarded to `references/`). To add a type, drop an image and append one entry to `references/manifest.json`; no front-end change needed.

## Prompt template library

The refs page answers "what does this layout look like"; the templates page answers "how do I write this kind of prompt". **191 templates** across nine directions — photo editing 25, hand-drawn 22, magazine/poster 21, knowledge graphics 22, 3D figurine 20, stickers 20, illustration 22, product 20, comic 19.

Each entry carries composition / lighting / palette, a ready-to-edit prompt body, and the mapped action + spec ids. They are adapted from eight public prompt collections (MIT / Apache-2.0 / CC BY 4.0 / CC0); **brand and studio names were replaced with style descriptions**, attribution is kept per category. Details: [`docs/08-提示词模板库.md`](docs/08-提示词模板库.md).

Endpoint: `GET /templates`. To add a category, drop a JSON file of the same shape into `references/templates/`.

## The two problems it solves

| Reference | Strength | Weakness | What MediaForge does |
|---|---|---|---|
| handraw-style | Structured IDs, works across agents, add a style with zero code | Output is free text, so models rewrite it; no composition validation; no execution layer | Adds a `SemanticInstruction` AST, a RuleEngine and per-target builders — prompts are rendered by code |
| dsh-images | Actually generates images: multi-provider, credentials, attachments, gallery | Tied to DSH; recipes are flat text; business logic lives inside the plugin | Orchestration extracted into a zero-dependency kernel, execution becomes pluggable executors, DSH side reuses dsh-images |

## Three domains

| Domain | ID prefixes | Actions | Default target | Capabilities |
|---|---|---|---|---|
| Image | `A-` `S-` `SP-` `P-` `K-` `B-` | 11 | `dsh-images` / `local` | text-to-image / img2img / inpaint / cutout / lineart / upscale / crop-and-grade / compress / resize / format / OCR |
| Video | `VA-` `VS-` `VSP-` `VP-` `VK-` `VB-` | 8 | `seedance` / `comfyui` | text-to-video / image-to-video / first-last frame / style restyle / duration extension / object removal / transcode / sequence animation |
| Audio | `AU-` `AV-` `ASP-` `AP-` `AK-` `AB-` | 6 | `tts` | TTS / voice cloning / music generation / dubbing / stem separation / denoise |

Audio keeps its "styles" in `voices/`, and `AV-` IDs mean voice timbre. Each domain ships 3 bundles built from real scenarios: milk-tea avatar, product short video, short-form voiceover.

7 of the 11 image actions default to the **on-device executor** (`local`): compress, resize, convert format, upscale, cutout, crop-and-grade, OCR — no network, no cost, no model.

## Quick start

No build step. Node ≥ 22.18 runs the TypeScript directly:

```bash
cd mediaforge

pnpm install                    # link the workspace (domains import each other)
pnpm test                       # 66 regression tests (26 compose + 10 run + 4 wiring + 13 local + 13 studio)

node packages/gateway/src/cli.ts domains    # check that all three domains load
node packages/gateway/src/cli.ts validate   # validate the three catalogs
node packages/gateway/src/cli.ts list --domain video

# Compose only — never sends a request
node packages/gateway/src/cli.ts build "B-01 | holding a milk tea" --ref https://example.com/me.jpg
node packages/gateway/src/cli.ts build "VB-02 | slow push-in" --first ./frame.png
node packages/gateway/src/cli.ts build "AB-01 | three new drinks today"

# Compose + execute (falls back to mock: writes an openable SVG, no network, no cost)
node packages/gateway/src/cli.ts run "VA-001 VS-008 VSP-02 | product close-up" --out out/vid

# On-device image tools: real processing, no model calls (see docs/05-本地图像工具.md)
node packages/gateway/src/cli.ts run "A-008 P-05 | shrink for web"  --ref ./photo.jpg --out out/c  # compress
node packages/gateway/src/cli.ts run "A-009 SP-02 | make it 3:4"    --ref ./photo.jpg --out out/r  # resize
node packages/gateway/src/cli.ts run "A-010 P-07 | convert to png"  --ref ./photo.jpg --out out/f  # format
node packages/gateway/src/cli.ts run "A-006 P-06 | upscale 2x"      --ref ./photo.jpg --out out/u  # upscale
node packages/gateway/src/cli.ts run "A-004 | remove background"    --ref ./photo.jpg --out out/k  # cutout
node packages/gateway/src/cli.ts run "A-011 P-08 | read the text"   --ref ./photo.jpg --out out/o  # OCR → .txt

# Natural-language retrieval across all three domains
node packages/gateway/src/cli.ts search "turn this photo into an anime vertical short"
node packages/gateway/src/cli.ts search "cut out this image and put it on white"

# Studio (v0.4): gallery / timeline / capability checks
node packages/gateway/src/cli.ts gallery --dir studio --limit 5
node packages/gateway/src/cli.ts studio --dir studio
node packages/gateway/src/cli.ts plan ./timeline.json
node packages/gateway/src/cli.ts build "VA-008 VP-05 | three-shot product cut" --first ./frame.png

# Export three SKILL bundles plus a clickable gallery
node packages/gateway/src/cli.ts export --out dist

node packages/service-http/src/server.ts    # local API + web UI at http://127.0.0.1:8787/ : /health /gallery /tools /ops /timeline /snapshots /capabilities
node packages/adapter-mcp/src/server.ts     # MCP stdio server

pwsh -File .\pack.ps1           # package into dist/mediaforge-<version>.zip (skips node_modules / out / dist)
```

## Layers

```
Access      agent chat / miniprogram / batch scripts / CLI / MCP
Gateway     gateway: domain registry, ID-based domain detection, cross-domain search, compose / run
Domain      domain-image / domain-video / domain-audio: prefixes + catalog + builders
Kernel      kernel: Resolver → RuleEngine → ProcessorChain → Builder → Executor
            + assets / capabilities / timeline / ops / canvas / secrets
Studio      studio: gallery, snapshots, replay-based undo, sequence planning, manifest
Execution   local (sharp + tesseract) / dsh-images / sd / flux / midjourney / preprocess / seedance / kling / comfyui / tts / mock
```

Four hard boundaries:

1. `kernel` knows nothing about any specific medium — only actions, items, rules, pipelines and payloads.
2. `domain-*` packages never import each other, and never import `gateway`. Dependencies only point downward.
3. IDs are not prompts. They must be compiled into an AST before rendering.
4. `compose()` only produces a payload and never sends a request; `run()` is the single entry point that does.

## Layout

```
packages/
  kernel/             shared kernel (zero dependencies)
    src/              types / domain / catalog / resolver / rule-engine / pipeline / search
                      / compose / run / config / export-skill
    src/executors/    mock / http (openai-images, generic) / router
  domain-image/       image domain: catalog + sd / flux / midjourney / dsh-images / preprocess / local
  domain-video/       video domain: catalog + seedance / kling / comfyui / generic-video / video-edit / ffmpeg
  domain-audio/       audio domain: catalog(voices/) + tts / music / audio-proc
  executor-local/     on-device image executor: sharp (compress/size/format/upscale/cutout) + tesseract.js (OCR)
    test/             local.test.ts (13)
  gateway/            domain registry, detection, cross-domain search, CLI
    test/             compose.test.ts (26) + run.test.ts (10) + v04.test.ts (4) + demo.ts
  studio/             studio facade: gallery / snapshots / replay undo / timeline / manifest
    test/             studio.test.ts (13)
  adapter-skill/      form A: export SKILL bundles
  adapter-openclaw/   form B: OpenClaw light plugin (injected API, no SDK dependency)
  adapter-cordis-dsh/ form C: DSH bridge (reuses dsh-images execution)
  adapter-mcp/        form D: MCP stdio server
  service-http/       local HTTP API plus a single-file web UI (web/index.html)
docs/
  00-架构设计.md       full design and trade-offs (Chinese, since v0.1)
  01-接入指南.md       integration steps per agent host
  02-数据规约.md       field tables, ID conventions, add-an-item workflow
  03-静态图链路交付.md stage one (image pipeline) delivery notes
  04-三域架构.md       three-domain split: structure, routing, extension, changes vs v0.1
  05-本地图像工具.md    on-device image tools: implementation and trade-offs (Chinese)
  06-v0.4-三项目融合.md v0.4 merge of the three reference projects (Chinese)
vendor/tessdata/        offline OCR models (chi_sim + eng, ~30MB)
```

## A real example

The same intent, compiled once per domain:

```
Image: B-01   (A-002 + S-012 + SP-01 + P-02 + K-01 K-04) | holding a milk tea (reference attached)
Video: VB-02  (VA-002 + VS-002 + VSP-01 + VP-03 + VK-01 VK-04) | slow push-in (first frame)
Audio: AB-01  (AU-001 + AV-001 + ASP-02 + AP-01 + AK-03) | three new drinks today
```

Image output for the `dsh-images` target:

```json
{
  "domain": "image",
  "target": "dsh-images",
  "positive": "img2img restyle, preserve the composition and subject of the reference image, gentle storybook illustration, soft muted palette, rounded shapes, warm light, holding a milk tea, facial features, identity",
  "negative": "different face, changed facial identity, deformed hands, extra fingers, distorted anatomy, extra limbs",
  "params": { "prompt": "...", "size": "1024x1024", "aspect_ratio": "1:1", "strength": 0.55, "image_weight": 1.5 },
  "assets": { "referenceImage": "https://example.com/me.jpg" }
}
```

Video output for the `seedance` target — only the `params` keys change; the positive semantics come from the same source:

```json
{
  "domain": "video",
  "target": "seedance",
  "params": { "duration": 5, "fps": 24, "ratio": "9:16", "strength": 0.8, "guidance": 8.5, "first_frame_image": "./frame.png" }
}
```

That is what "accuracy" means here, in a verifiable form: the ID-to-semantics rendering is fixed by code, and switching models only swaps the mapping.

## Distribution matrix

| Runtime | Recommended form | Notes |
|---|---|---|
| DSH | Cordis bridge + dsh-images | Reuses its providers, credentials, attachments and gallery; the bridge only validates IDs and builds the payload |
| Codex / WorkBuddy | SKILL bundles (three) | Copy into the skills directory; `MediaForge-image` / `-video` / `-audio` each cover one domain, so a model never loads three ID systems at once |
| Claude Code | SKILL bundle + MCP | Point `.mcp.json` at `packages/adapter-mcp/src/server.ts` |
| Qwen / Doubao | MCP + knowledge base | No SKILL contract loader, so use MCP or a RAG fallback |
| Your own miniprogram | gateway + HttpExecutor | Import the gateway directly; the frontend only picks IDs |

## Executor configuration

`compose()` produces the payload; only `run()` sends requests. Executors come from a config file, never hard-coded:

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

- `media` restricts which medium an executor handles, `targets` restricts which targets — both are hard conditions;
- a missing executor returns `NO_EXECUTOR` explicitly: no empty assets, no silent fallback;
- `apiKey` accepts `env:VAR`; a missing variable fails immediately instead of sending an empty key;
- mock always sorts last and only acts as a backstop, producing a media-specific SVG card (image card / video frame strip / audio waveform).

## Status

| Module | Status |
|---|---|
| kernel: types / load validation / resolve / rules / pipeline / search / compose | Ready |
| domain-image: 11 actions / 13 styles / 5 specs / 8 params / 6 constraints / 3 bundles | Ready (7 actions run on-device) |
| domain-video: 8 actions / 8 styles / 5 specs / 5 params / 5 constraints / 3 bundles | Ready (mapping + mock, no real provider yet) |
| domain-audio: 6 actions / 6 voices / 4 specs / 3 params / 4 constraints / 3 bundles | Ready (mapping + mock, no real provider yet) |
| executor-local: compress / resize / format / upscale / cutout / OCR | Ready (sharp + tesseract, verified offline) |
| execution: mock / http / router / config | Ready |
| gateway + CLI + 66 tests | Ready |
| service-http / adapter-mcp / adapter-skill | Ready (smoke-tested, includes /tools) |
| Web workbench (single-file page: gallery / refs / tools / canvas / timeline / snapshots / providers) | Ready (verified in a browser) |
| Reference gallery (170 layout types, manifest, `/references` endpoints) | Ready, attribution kept |
| Prompt template library (9 categories, 191 templates, `/templates`) | Ready, attribution kept |
| adapter-openclaw / adapter-cordis-dsh | Ready, unit-tested, pending host integration |
| Real ComfyUI integration and cross-domain chaining | Not started |
| ML cutout (`@imgly/background-removal-node` failed to install; flat-color flood fill only) | Open |

Full design: [`docs/00-架构设计.md`](docs/00-架构设计.md), [`docs/04-三域架构.md`](docs/04-三域架构.md) and [`docs/05-本地图像工具.md`](docs/05-本地图像工具.md).
