/**
 * 凭据解析：把密钥从「写死在配置里」变成一条可追溯的解析链。
 *
 * 借鉴 dsh-images 的凭据管理：配置只写引用（env:/file:/keychain:），
 * 真实值来自环境变量、密钥文件或宿主注入，且日志里必须能脱敏打印。
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

export type SecretSource = "env" | "file" | "inline";

export interface SecretResolution {
  value?: string;
  source: SecretSource;
  /** 脱敏后的引用，可以安全写日志 */
  ref: string;
  error?: string;
}

export class SecretError extends Error {
  code = "SECRET_MISSING";
  constructor(message: string) {
    super(message);
    this.name = "SecretError";
  }
}

/** 解析 `env:VAR` / `file:./secrets.json#key` / 直接字面量 */
export function resolveSecret(ref?: string, opts: { fileBase?: string; env?: Record<string, string | undefined> } = {}): SecretResolution {
  if (!ref) return { source: "inline", ref: "(空)", error: "未配置凭据引用" };
  const env = opts.env ?? process.env;

  if (ref.startsWith("env:")) {
    const name = ref.slice(4).trim();
    const value = env[name];
    return value ? { value, source: "env", ref: `env:${name}` } : { source: "env", ref: `env:${name}`, error: `环境变量 ${name} 未设置` };
  }

  if (ref.startsWith("file:") || ref.startsWith("keychain:")) {
    const body = ref.replace(/^(file|keychain):/, "");
    const [rawPath, key] = body.split("#");
    const path = resolve(opts.fileBase ?? process.cwd(), rawPath);
    if (!existsSync(/* turbopackIgnore: true */ path)) return { source: "file", ref: `file:${rawPath}#${key ?? ""}`, error: `密钥文件不存在: ${path}` };
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8")) as Record<string, unknown>;
    } catch {
      return { source: "file", ref: `file:${rawPath}#${key ?? ""}`, error: `密钥文件不是合法 JSON: ${path}` };
    }
    if (!key) return { source: "file", ref: `file:${rawPath}`, error: "密钥文件引用需要 #键名" };
    const value = parsed[key];
    return typeof value === "string" && value
      ? { value, source: "file", ref: `file:${rawPath}#${key}` }
      : { source: "file", ref: `file:${rawPath}#${key}`, error: `密钥文件里没有 ${key}` };
  }

  // 字面量：允许，但调用方要自己承担泄漏风险
  return { value: ref, source: "inline", ref: maskSecret(ref) };
}

/** 取不到就抛，别让请求带着空密钥发出去 */
export function requireSecret(ref?: string, opts: { fileBase?: string; env?: Record<string, string | undefined>; provider?: string } = {}): string {
  const result = resolveSecret(ref, opts);
  if (!result.value) {
    throw new SecretError(`${opts.provider ? `${opts.provider} ` : ""}凭据不可用（${result.ref}）：${result.error}`);
  }
  return result.value;
}

/** 脱敏：保留首尾 3 位，中间固定星号，长度信息不泄漏 */
export function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "***";
  return `${value.slice(0, 3)}${"*".repeat(6)}${value.slice(-3)}`;
}

/** 从多段引用按顺序取第一个可用的（主备密钥常见需求） */
export function firstAvailable(refs: string[], opts: { fileBase?: string } = {}): { value: string; ref: string } | undefined {
  for (const ref of refs) {
    const result = resolveSecret(ref, opts);
    if (result.value) return { value: result.value, ref: result.ref };
  }
  return undefined;
}
