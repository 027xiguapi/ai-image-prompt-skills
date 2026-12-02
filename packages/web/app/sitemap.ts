import type { MetadataRoute } from "next";
import { getLibraryData } from "@/lib/server/api";

export const revalidate = 86400;

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

/** 3719 条图库条目 + 几个入口页，一次列出；上限 5 万条，留足余量 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { entries } = await getLibraryData();
  const now = new Date();

  const fixed: MetadataRoute.Sitemap = [
    { url: `${SITE}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/library`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE}/create`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE}/docs`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
  ];

  return fixed.concat(
    entries.map((e) => ({
      url: `${SITE}/library/${encodeURIComponent(e.code)}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: e.kind === "tpl" ? 0.7 : 0.6,
    })),
  );
}
