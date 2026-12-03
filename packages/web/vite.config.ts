import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vinext from "vinext";

/**
 * vinext：用 Vite 跑 Next.js（App Router / RSC / Route Handler）。
 *
 * - `vite dev`   开发（替代 next dev）
 * - `vite build` 生产构建，配合 next.config 的 output:"standalone" 产出 dist/standalone
 * - `node dist/standalone/server.js` 启动生产服务
 *
 * Next 的 next.config.mjs、app/、public/ 都保持原样，由 vinext 读取。
 */
const require = createRequire(import.meta.url);

/** 宿主可选安装的 ML 抠图库；没安装时用空模块占位，让运行期自然回退 */
function optionalImglyAlias() {
  try {
    require.resolve("@imgly/background-removal-node");
    return {};
  } catch {
    return {
      resolve: {
        alias: {
          "@imgly/background-removal-node": fileURLToPath(
            new URL("./lib/server/stubs/imgly-empty.ts", import.meta.url),
          ),
        },
      },
    };
  }
}

export default defineConfig(({ command }) => ({
  plugins: [vinext()],
  ...optionalImglyAlias(),
  // ag-psd 的 "module" 入口其实是 CJS 代码（dist-es 里带 "use strict"，顶层 this 取模块），
  // dev 的 SSR 预打包会把它包成 __cjs_interop__，运行时抛 "__cjs_module_runner_transform"。
  // 只在 dev 把它交给 Node 原生 require 的真实 CJS 构建（dist/index.js）；
  // 生产构建不动，避免 standalone 产物漏掉外部依赖。
  optimizeDeps: {
    exclude: ["ag-psd"],
  },
  ...(command === "serve" ? { ssr: { external: ["ag-psd"] } } : {}),
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
  },
}));
