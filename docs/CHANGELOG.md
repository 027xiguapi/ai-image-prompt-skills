# Changelog

All notable changes to **Milk Tea Circle** (repo: `ai-image-prompt-skills`, engine id: `milktea`) are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow the root `package.json` version.

## [Unreleased]

### Added

- **Qiniu OSS sync**: generated / edited / exported images, videos and audio are mirrored to Qiniu Cloud with content-hash object keys (`mediaforge/image/YYYY/MM/<sha16>.png`), `oss` metadata on gallery entries, `/api/asset` 302 to CDN (local proxy for canvas), `GET /api/storage` and `POST /api/storage/sync` for backfilling existing assets. Upload failures never block local storage. See `docs/17-对象存储.md`.
- Shareable template detail pages at `/templates/<CODE>` with copyable prompt, composition/structure/light/palette, provenance and related samples.
- One-command installer (`scripts/install.mjs`) for WorkBuddy skills + MCP bundle.
- English README (`README_EN.md`) and a first-screen demo GIF.
- GitHub Release notes (`RELEASE.md`) and this changelog.

### Changed

- Public brand is **Milk Tea Circle**; GitHub repository is `ai-image-prompt-skills`. Internal identifiers (`@milktea/*`, `milktea.config.json`) are unchanged.
- Site icon and in-app logos replaced with the Milk Tea Circle mascot.

## [0.4.0]

### Added

- **Three-project merge**: asset store (sha dedupe + derivation chain), capability table, timeline IR, atomic edits with undo stack, canvas document, and credential resolution chain in the kernel.
- **Whiteboard explainer video** (`VA-009`): draws frames with code and synthesizes speech locally — zero image-generation cost, pixel-identical re-renders. Four picture modes, camera moves, transitions and storyboard linting.
- **WorkBuddy release bundle**: `pnpm build:workbuddy` produces a self-contained zip with 12 SKILL.md files and an MCP bundle, no source or `node_modules`.
- **Gallery SKILL**: 2,040 visual assets (170 layouts + 191 templates + 1,679 cases) packaged with a read-only `pick.mjs` / `compose.mjs` entry.
- **Web workbench**: gallery, unified library, creation studio, tools, canvas, timeline, snapshots and capabilities pages, all in one Next.js process.
- **PostgreSQL accounts**: registration/login, server sessions, admin/user roles, enable/disable, password change, pagination and audit log.
- **PostgreSQL credit wallet**: 100 credits on signup, per-action charging, credit packages, orders, admin grant and an aggregate payment gateway with a mock fallback.
- **QQ connect login** with its own local credit system, coexisting with PostgreSQL accounts.

### Changed

- Frontend migrated to **Tailwind CSS v4** with design tokens in `@theme` under `app/globals.css`.
- Workbench upgraded to **Next.js App Router** with pages and `/api` in a single process.
- SKILL packages became self-contained: each embeds its catalog and renderer in `bin/compose.mjs`, runnable outside the repo.
- Templates and cases moved to a server-side aggregation API (first-screen payload cut from ~2.6 MB to ~220 KB).

### Fixed

- Self-contained MCP bundle startup and local executor wiring.
- `scene.note` type error that broke the web build.
- Package scripts now exclude upstream `github/` sources and `.next` caches from release artifacts.

## [0.3.0]

### Added

- Initial three-domain orchestration: image / video / audio catalogs, resolver, rule engine, pipeline and natural-language search.
- Executor layer: mock, HTTP, router and configuration with pluggable targets.
- SKILL packages, OpenClaw plugin, DSH Cordis bridge and MCP stdio server as four distribution forms.
- Local image executor: compress, resize, convert, upscale, cutout, crop/color and OCR.
- Studio facade: gallery, snapshots, replay-based undo, timeline and manifest export.

---

See [RELEASE.md](RELEASE.md) for the publishable notes of the current version.
