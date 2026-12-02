import type { MetadataRoute } from "next";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
/** Host 指令只认域名，不带协议与路径 */
const HOST = SITE.replace(/^https?:\/\//, "");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // 接口与账号页没必要抓，抓了也只是浪费配额
        disallow: ["/api/", "/login", "/wallet"],
      },
    ],
    sitemap: `${SITE}/sitemap.xml`,
    host: HOST,
  };
}
