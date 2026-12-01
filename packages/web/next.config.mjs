/**
 * Next.js 只做前端：
 * 所有 /api/* 请求原样代理到现有 service-http（默认 8787），后端与 CLI 不动。
 */
const API_ORIGIN = process.env.MEDIAFORGE_API_ORIGIN || "http://127.0.0.1:8787";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/:path*` }];
  },
};

export default nextConfig;
