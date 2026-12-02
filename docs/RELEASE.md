# Release v0.4.0 — Milk Tea Circle

> Repo: `ai-image-prompt-skills` · Engine: `mediaforge` · Requires Node.js ≥ 22.18

Copy the section below into the GitHub Release body.

---

## What's new

This release turns the project into a complete cross-agent media orchestration stack: one kernel, three domains, a 2,040-asset library, and a web workbench with accounts and credits.

- **Three-project merge** — the missing pieces of the pipeline are now in the kernel: asset store, capability table, timeline IR, atomic edits with undo, canvas document, and credential resolution.
- **Whiteboard explainer video** (`VA-009`) — frames drawn by code, speech synthesized locally, subtitles burned in, MP4 out. Zero image-generation cost; the same storyboard renders pixel-identically every time.
- **Web workbench** — gallery, unified library, creation studio, tools, canvas, timeline, snapshots and capabilities, all in one Next.js process. Public brand is now **Milk Tea Circle**.
- **Accounts & credits** — PostgreSQL registration/login, roles and audit log; 100 credits on signup, per-action charging, credit packages and an aggregate payment gateway (mock fallback for local development).
- **2,040-asset library** — 170 layouts, 191 prompt templates and 1,679 case samples, each with a stable ID, source and licence.
- **Self-contained skill packs** — 12 SKILL.md files plus a single-file MCP bundle; they run outside the repo with no `node_modules`.

## Install

**One command (WorkBuddy skills + MCP):**

```bash
curl -fsSL https://raw.githubusercontent.com/027xiguapi/ai-image-prompt-skills/main/scripts/install.mjs | node
```

The installer downloads this release, copies skills into `~/.workbuddy-ai/skills/`, installs the MCP bundle into `~/.workbuddy-ai/mcp/`, and merges the `mediaforge` MCP entry into `~/.workbuddy-ai/mcp.json`. Restart your WorkBuddy session afterwards; on the connector page, click **Trust** for the MCP server.

**From source (full workbench):**

```bash
git clone https://github.com/027xiguapi/ai-image-prompt-skills.git
cd ai-image-prompt-skills
pnpm install
pnpm test
pnpm --filter @mediaforge/web dev     # http://localhost:3000
```

## Assets in this release

| File | What it is |
| --- | --- |
| `mediaforge-workbuddy-v0.4.0.zip` | One-click WorkBuddy bundle: 12 skills + self-contained MCP + config template (~63 MB) |
| `mediaforge-0.4.0.zip` | Full source archive (no `node_modules`) |

Rebuild locally with `pnpm build:workbuddy` / `pnpm build:all`. Run `pnpm audit:release` before publishing — exit code 2 means local paths, private keys, tokens or video files leaked into the artifact.

## Verify the install

- Ask your agent: **"B-01 是什么组合？"** — it should report the action, style, spec, params and constraints.
- Call MCP tool `mediaforge_domains` — expect `image` / `video` / `audio`, `loadErrors: 0`, and 9 tools.
- Open `http://localhost:3000` — the gallery should render with the Milk Tea Circle mascot in the top bar.

## Known limits

- Real ComfyUI integration and cross-domain chaining (generate an image, then animate it) are not started.
- ML-based cutout is pending; the current implementation is a pure-colour flood fill.
- Local image actions (compress, upscale, OCR) need `sharp` and `tesseract.js`; everything else works without them.
- The bundled payment gateway falls back to mock mode until `EPAY_*` is configured.

## Thanks

Built on [handraw-style](https://github.com/yang0/handraw-style), [dsh-images](https://github.com/kadaliao/dsh-images), [dsh-drawai](https://github.com/fourzkw/dsh-drawai), and eight open-source prompt/case collections. Their licences and author credits are preserved in every library entry and in `references/README.md`.

Full history: [CHANGELOG.md](CHANGELOG.md)
