# 10 · Next.js 工作台（前后端同进程）

> 状态：已完成。`packages/service-http` 目录已删除，工作台是 MediaForge 唯一的前端与唯一的 HTTP 入口。

## 1. 为什么要合

原来分两套：

- `packages/service-http`：`node:http` 起一个 8787 进程，`server.ts` 里手写路由，同时吐一个 1.7k 行的单文件页面 `web/index.html`；
- `packages/web`：Next 只做前端，`/api/*` 通过 rewrite 反向代理到 8787。

问题有三个：两处路由要同步维护；两套页面（单文件 JS 与 React）功能重复；起服务要按顺序先开 8787 再开 3000，任何一边挂了页面就空。

合并后的形态：

```
浏览器 ──▶ Next.js 进程（3000）
             ├─ app/*            七个页面（React）
             └─ app/api/[...path] Route Handler ──▶ lib/server/api.ts（handleApi）
                                                        └─ kernel / studio / gateway / executor-local
```

一个进程，一条请求链，没有代理。

## 2. 目录与职责

```
packages/web/
├── app/
│   ├── page.tsx                画廊
│   ├── library/page.tsx        图库（版式 + 模板 + 案例）
│   ├── tools/page.tsx          工具（预览 + 本机工具 + 原子编辑）
│   ├── canvas/page.tsx         画布
│   ├── timeline/page.tsx       时间轴
│   ├── snapshots/page.tsx      快照
│   ├── providers/page.tsx      能力表
│   └── api/[...path]/route.ts  GET / POST / OPTIONS → handleApi
├── components/
│   ├── TopBar.tsx              七页导航
│   ├── Lightbox.tsx            灯箱：上一张 / 下一张、← →、Esc
│   ├── gallery/ library/ tools/ providers/
│   ├── ops/OpsPanel.tsx        原子编辑队列 + 撤销 / 重做
│   ├── canvas/CanvasView.tsx   canvas 2D 舞台、拖动、图层、保存、转时间轴
│   ├── timeline/TimelineView.tsx 镜头表格、从画布载入、编译帧计划
│   └── snapshots/SnapshotsView.tsx
└── lib/
    ├── api.ts                  fetch 封装 + 编号 / 体积格式化
    ├── types.ts                前端类型（GalleryEntry / CanvasDoc / Timeline / EditOp …）
    ├── convert.ts              画布 → 时间轴
    └── server/api.ts           全部接口实现
```

`lib/server/api.ts` 只处理 `Request → Response`，不依赖 `node:http`、不 `process.exit`、不读 `import.meta`：它既能被 Route Handler 调，也能被测试直接 `new Request(...)` 调。

## 3. 数据目录

启动时向上找同时含 `references/` 与 `packages/` 的目录作为仓库根，因此从仓库根或 `packages/web` 启动都成立。

| 变量 | 作用 | 默认 |
|---|---|---|
| `MEDIAFORGE_STUDIO_DIR` | 资产仓 / 画廊 / 画布 / 快照目录 | `<repo>/studio` |
| `MEDIAFORGE_CONFIG` | 配置文件路径 | `<repo>/mediaforge.config.json` |

## 4. 迁移映射（旧 → 新）

| 旧（service-http） | 新（web） |
|---|---|
| `src/server.ts` 手写路由 | `lib/server/api.ts` 的 `handleApi`（Route Handler 直接调用） |
| `web/index.html` 页面与内联 JS | `app/*` + `components/*`（React） |
| 8787 进程 + 3000 代理 | 3000 单进程 |
| `/asset?id=` `/gallery` `/tools` … | `/api/asset?id=` `/api/gallery` `/api/tools` …（裸路径仍兼容） |

旧页面里四块功能已逐个重写为组件：

- 原子编辑 → `OpsPanel`（队列、执行、撤销、重做、清空）；
- 画布 → `CanvasView`（新建、从画廊图片资产加图层、拖拽、图层列表、保存、生成时间轴）；
- 时间轴 → `TimelineView`（镜头增删改、从已保存画布载入、编译帧计划与 error/warn）；
- 快照 → `SnapshotsView`（保存、列表、跳工具页查看）。

画布 → 时间轴不再是"页面内全局状态"：`CanvasView` 生成时间轴后写入 `sessionStorage` 再跳 `/timeline`，`TimelineView` 启动时读取；同时可从 `/api/gallery?kind=canvas` 载入任意历史画布。

## 5. 打包要点

workspace 包是 TS 源码直出（无构建产物），因此：

- `next.config.mjs` 的 `transpilePackages` 列了 studio / gateway / kernel / executor-local / 三个 domain 包；
- `serverExternalPackages` 保留 `sharp` / `tesseract.js` / `@imgly/background-removal-node`，不让打包器把原生依赖打进产物；
- `tsconfig.json` 开了 `allowImportingTsExtensions`（workspace 内部 import 带 `.ts` 后缀）与 `noEmit`；
- `executor-local` 里 tessdata 路径用 `join(dirname(fileURLToPath(import.meta.url), ...))` 拼——`new URL(相对路径, import.meta.url)` 会被打包器当成静态资源去解析；可选 ML 依赖用 `import(/* webpackIgnore: true */ ...)`。

当前版本 **Next 16.4.6**，dev 与 build 都走 Turbopack。Turbopack 对运行时的动态文件访问（找仓库根、读 config / secrets / 密钥文件、按 id 读资产、写资产目录）会告警「whole project traced」，这些路径本来就是部署后才知道的，所以在对应调用上标了 `/* turbopackIgnore: true */`：

- `packages/web/lib/server/api.ts`：`findRepoRoot` 的 `resolve(start)`、`existsSync(CONFIG_PATH)`、`POST /gallery` 的 `readFileSync(file)`；
- `packages/kernel/src/config.ts`、`secrets.ts` 的 `existsSync` / `readFileSync`；
- `packages/kernel/src/assets.ts` 写资产的 `join`；
- `packages/executor-local/src/index.ts` 参考图路径 `resolve`。

新增这类"运行时才知道路径"的读写时，同样要加这个注释，否则 `next build` 会把整个仓库（含 `github/`、`dist/`）当成依赖去追踪。

## 6. 怎么加一个页面

1. `app/<name>/page.tsx` —— 只做一行转发到组件；
2. `components/<name>/<Name>View.tsx` —— `"use client"`，用 `lib/api.ts` 里的 `api()` 取数；
3. 需要新接口就在 `lib/server/api.ts` 的 `handleApi` 里加一条 `if (method === ... && pathname === ...)`，同时在 `docs/04-三域架构.md` 11.5 的表里补一行；
4. 顶栏 `components/TopBar.tsx` 的 `NAV` 加一项。

## 7. 验证清单

```powershell
pnpm --filter @mediaforge/web build        # 应通过 10 条路由 + 类型检查
pnpm --filter @mediaforge/web start        # http://127.0.0.1:3000
```

- 七个页面都 200，且首屏不报错；
- `/api/health` 返回三域统计；
- `/api/gallery` 有数据，`/api/asset?id=` 返回正确 content-type；
- `/api/tools`（compress）能产出新资产；
- `/api/canvas` 存画布 → `/api/gallery?kind=canvas` 能看到 → `/api/timeline` 能编译出帧；
- `/api/ops` 裁切一次，栈 +1，撤销后回到原图。
