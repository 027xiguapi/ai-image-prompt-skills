# @mediaforge/web · Studio 工作台（Next.js 全栈）

奶茶圈（引擎 `mediaforge`）唯一的前端，也是唯一的后端入口。页面和接口都在这个 Next 应用里，**没有独立后端进程、没有反向代理、没有第二套页面**。

- 页面：`app/` 下七个路由（画廊 / 图库 / 工具 / 画布 / 时间轴 / 快照 / 能力表）；
- 接口：`app/api/[...path]/route.ts` 一条通配 Route Handler，交给 `lib/server/api.ts` 的 `handleApi(request)`；
- 内核：`lib/server/api.ts` 是全部 API 实现（health / domains / catalog / search / compose / generate|run / capabilities / gallery / tools / ops / snapshots / canvas / timeline / manifest / asset / cases / templates / references / refs），共用 workspace 里的 studio、gateway、kernel、executor-local。

## 目录

```
app/
  layout.tsx                顶栏 + 全局样式（Tailwind v4 入口）
  globals.css               Tailwind 入口：@theme 设计令牌 + @layer base/components
  postcss.config.mjs        @tailwindcss/postcss（Next 16 + Turbopack）
  page.tsx                  画廊（/）
  library/page.tsx          图库（/library）
  tools/page.tsx            工具（/tools?id=...）
  canvas/page.tsx           画布（/canvas）
  timeline/page.tsx         时间轴（/timeline）
  snapshots/page.tsx        快照（/snapshots）
  providers/page.tsx        能力表（/providers）
  api/[...path]/route.ts    全部 API 的入口（GET/POST/OPTIONS，nodejs runtime）
components/
  TopBar.tsx                导航（七页）
  Lightbox.tsx              全屏灯箱：上一张 / 下一张、方向键、Esc
  gallery/GalleryView.tsx
  library/LibraryView.tsx
  tools/ToolsView.tsx       预览 + 本机工具
  ops/OpsPanel.tsx          原子编辑队列 + 撤销 / 重做
  canvas/CanvasView.tsx     画布舞台（canvas 2D + 拖动）、图层、保存、转时间轴
  timeline/TimelineView.tsx 镜头表格、从画布载入、编译帧计划
  snapshots/SnapshotsView.tsx
  providers/ProvidersView.tsx
lib/
  api.ts                    请求封装、编号 / 体积格式化
  types.ts                  接口类型（GalleryEntry / CanvasDoc / Timeline / EditOp …）
  convert.ts                画布 → 时间轴
  server/api.ts             全部 API 实现（handleApi）
```

## 样式：Tailwind CSS v4

`app/globals.css` 是唯一样式入口：`@import "tailwindcss"` → `@theme` 里放纸感米白 + 砖红令牌（`--color-accent` / `--color-panel` / `--radius-card` / `--font-serif` …，自动生成 `bg-accent`、`text-muted`、`border-line` 等工具类）→ `@layer base` 放全局重置与元素默认值 → `@layer components` 用 `@apply` 把原来的语义类（`panel` / `tile` / `chip` / `fold` / `remix` …）重写了一遍，所以 9 个页面的 JSX 基本没动，改一处样式全局生效。新代码直接写工具类即可，两种可以混用；`postcss.config.mjs` 挂 `@tailwindcss/postcss`，Next 16 + Turbopack 构建会自动读取。

注意 `@theme` 里的 `--text-*-line-height` 被设成 `1.55`，对齐原设计的全局行高；否则 `text-sm` / `text-xs` 会带 Tailwind 默认固定行高，整页会挪 1～2px。

## 启动

```bash
pnpm --filter @mediaforge/web dev     # http://127.0.0.1:3000
# 或生产模式
pnpm --filter @mediaforge/web build && pnpm --filter @mediaforge/web start
```

数据目录默认是仓库根的 `studio/`，可用环境变量覆盖：

| 变量 | 作用 | 默认 |
|---|---|---|
| `MEDIAFORGE_STUDIO_DIR` | 资产仓 / 画廊 / 画布 / 快照目录 | `<repo>/studio` |
| `MEDIAFORGE_CONFIG` | 配置文件路径 | `<repo>/mediaforge.config.json` |

仓库根定位不依赖启动时的工作目录：`lib/server/api.ts` 会向上找到同时含 `references/` 与 `packages/` 的目录当仓库根。

## 创作台与二次创作

- `/create`：智能体（`POST /api/agent/recommend`）配版式 / 画风 / 主题色，或直接选模板填主体。**参数设置默认收起**（`components/Fold.tsx`），标题行只留一行摘要：版式 · 画幅 · 画风 · 主色 / 点缀；展开才出画幅、风格、执行器、模板结构与提示词全文。
- `/create?remix=ref:EC-005`（也支持 `tpl:` / `case:`）：图库详情点「二次创作」进来，继承那张图的版式参数，上传自己的产品图后 `POST /api/remix`。
- `/api/remix` 优先走真实图生图执行器（`A-002` + `referenceImage`）；只有 mock 时回落到 `composeLayoutPoster()`（`@mediaforge/executor-local`，sharp 合成左文案 / 右产品 / 底部色带），保证一定有成品图入库。
- `/api/colors`：主题色表带 `hex`（`paletteHex()` 兜底），供二次创作的色块选择器用；版式完整提示词从 `references/layouts/<code>.md` 读，随 `/api/library` 的 `ref.prompt` 返回。

## 打包相关

`next.config.mjs` 里有两处为「把 workspace 包一起编译」做的设置：

- `transpilePackages`：studio、gateway、kernel、executor-local、三个 domain 包都要转译（它们是 TS 源码直出，没有构建产物）；
- `serverExternalPackages`：`sharp`、`tesseract.js`、`@imgly/background-removal-node` 保持外部依赖，不被打包器打进 bundle。

`packages/executor-local` 里两处为打包做的适配：tessdata 路径用 `join(dirname(fileURLToPath(import.meta.url), ...))` 拼（`new URL(相对路径, import.meta.url)` 会被当成静态资源解析）；可选 ML 依赖用 `import(/* webpackIgnore: true */ ...)`，没装时自动回落到泛洪抠图。

Next **16.4.6**，dev 和 build 都用 Turbopack。运行时的动态文件访问（仓库根探测、config/secrets、按 id 读写资产）会被 Turbopack 判定为「whole project traced」，对应调用已标注 `/* turbopackIgnore: true */`（`lib/server/api.ts`、`kernel/{config,secrets,assets}.ts`、`executor-local/src/index.ts`）；新增同类动态路径读写时照此标注。

迁移映射与路由全表见仓库根 [`docs/10-Next工作台.md`](../../docs/10-Next工作台.md)。
