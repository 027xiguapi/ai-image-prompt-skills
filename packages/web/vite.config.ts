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

export default defineConfig({
  plugins: [vinext()],
  ...optionalImglyAlias(),
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
  },
});
