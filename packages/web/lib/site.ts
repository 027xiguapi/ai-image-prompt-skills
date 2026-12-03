/** 站点根地址与绝对链接工具：metadata、JSON-LD、sitemap 共用 */

export const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

/** 站内相对地址补成绝对地址，结构化数据要求绝对 URL */
export function absolute(url: string): string {
  if (!url) return SITE;
  return /^https?:\/\//i.test(url) ? url : `${SITE}${url.startsWith("/") ? "" : "/"}${url}`;
}

/** 把提示词压成一行，用于 description */
export function flatten(text: string, limit = 150): string {
  const t = String(text ?? "")
    .replace(/[#>*`|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > limit ? `${t.slice(0, limit)}…` : t;
}
