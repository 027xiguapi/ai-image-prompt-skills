/**
 * 交付包：把 manifest、源稿、预览、proof 和各格式产物打成一个 zip。
 * 只做打包，不做业务判断；文件清单由 planDeliver 决定。
 */
import { zipSync } from "fflate";

export interface PackageOptions {
  /** zip 内路径 → 字节 */
  files: Record<string, Uint8Array | string>;
  /** 0-9，默认 6 */
  level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
}

/** 打包并返回 zip 字节；字符串按 UTF-8 写入 */
export function packageDelivery(opts: PackageOptions): Buffer {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, value] of Object.entries(opts.files)) {
    entries[path] = typeof value === "string" ? new TextEncoder().encode(value) : value;
  }
  const zipped = zipSync(entries, { level: opts.level ?? 6, mtime: new Date() });
  return Buffer.from(zipped);
}
