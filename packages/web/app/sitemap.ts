import type { MetadataRoute } from "next";
import { getLibraryData } from "@/lib/server/api";
import { TUTORIALS } from "@/lib/content/tutorials";
import { CASE_CATS, REF_CATS, TPL_CATS } from "@/lib/content/categories";

export const revalidate = 86400;

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

/**
 * 内容站结构：
 *   /            内容入口（教程 + 案例库 + 提示词库）
 *   /tutorials   教程列表 + 每篇长文
 *   /cases       案例库 + 九个分类
 *   /prompts     提示词库 + 版式 5 类 / 模板 9 类
 *   /library/*   条目独立页（提示词与案例的落地页）
 * 上限 5 万条，当前约 2100 条，留足余量。
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { entries } = await getLibraryData();
  const now = new Date();

  const hub: MetadataRoute.Sitemap = [
    { url: `${SITE}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/tutorials`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${SITE}/cases`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${SITE}/prompts`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${SITE}/create`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE}/relight`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE}/lossless`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE}/docs`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
  ];

  const tutorials: MetadataRoute.Sitemap = TUTORIALS.map((t) => ({
    url: `${SITE}/tutorials/${t.slug}`,
    lastModified: new Date(t.updated),
    changeFrequency: "monthly" as const,
    priority: 0.8,
  }));

  const cats: MetadataRoute.Sitemap = [
    ...CASE_CATS.map((c) => ({
      url: `${SITE}/cases/${c.key}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...REF_CATS.map((c) => ({
      url: `${SITE}/prompts/ref-${c.key}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...TPL_CATS.map((c) => ({
      url: `${SITE}/prompts/${c.key}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];

  return hub.concat(
    tutorials,
    cats,
    entries.map((e) => ({
      url: `${SITE}/library/${encodeURIComponent(e.code)}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: e.kind === "case" ? 0.6 : 0.65,
    })),
  );
}
