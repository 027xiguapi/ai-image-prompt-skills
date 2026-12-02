/**
 * Next.js 单进程同时管前后端：
 *   /            页面（React）
 *   /api/*       Route Handler → lib/server/api.ts 的 handleApi
 * 工作区包是 TS 源码，交给 Next 一起编译。
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // vinext / Next 自托管：vite build 产出 dist/standalone，用 node dist/standalone/server.js 启动
  output: "standalone",
  transpilePackages: [
    "@mediaforge/studio",
    "@mediaforge/gateway",
    "@mediaforge/kernel",
    "@mediaforge/executor-local",
    "@mediaforge/domain-image",
    "@mediaforge/domain-video",
    "@mediaforge/domain-audio",
  ],
  serverExternalPackages: ["sharp", "tesseract.js", "@imgly/background-removal-node", "pg"],
  // 数据里存的参考图地址是根路径 /refs/...（沿用旧页面），统一转到接口路由
  async rewrites() {
    return [{ source: "/refs/:path*", destination: "/api/refs/:path*" }];
  },
};

export default nextConfig;
