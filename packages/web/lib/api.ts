export const API = "/api";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { "content-type": "application/json" },
    cache: "no-store",
    ...init,
  });
  let body: unknown = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  if (!res.ok) {
    const msg = (body as { error?: string }).error || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  // 生成类接口成功后刷新顶栏积分余额（AuthProvider 监听）
  if ((init?.method ?? "GET").toUpperCase() === "POST" && /^\/(generate|run|compose|remix|relight)(\?|$)/.test(path)) {
    window.dispatchEvent(new Event("mf:credits-changed"));
  }
  return body as T;
}

export const assetUrl = (id: string) => `${API}/asset?id=${encodeURIComponent(id)}`;
/** 强制走本地画廊读文件：画布编辑、下载这类需要同源/CORS 的场景用它 */
export const localAssetUrl = (id: string) => `${assetUrl(id)}&local=1`;
/** 条目对外地址：七牛 CDN 优先，没上传成功就退回本地代理 */
export const entryUrl = (entry: { id: string; oss?: { url?: string; status?: string } }) =>
  entry.oss?.status === "ok" && entry.oss.url ? entry.oss.url : assetUrl(entry.id);
export const refUrl = (file: string) => `${API}/refs/${file.replace(/^\/+/, "")}`;

export const fmtBytes = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)}MB` : `${(n / 1024).toFixed(1)}KB`;

export const codeOf = (i: number) => `MF-${String(i + 1).padStart(3, "0")}`;

export const isImageEntry = (e: { media: string; mime: string }) =>
  e.media === "image" && String(e.mime || "").startsWith("image/");

export const groupOf = (e: { kind: string }) =>
  e.kind === "text"
    ? "text"
    : e.kind === "canvas"
      ? "canvas"
      : e.kind === "snapshot"
        ? "snapshot"
        : e.kind === "design"
          ? "design"
          : e.kind === "deliverable"
            ? "deliverable"
            : "image";
