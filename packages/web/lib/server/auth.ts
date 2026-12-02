/**
 * QQ 互联登录（OAuth2 授权码）+ 本地签名会话。
 *
 * 凭据走环境变量，缺失时提供清晰提示，不伪造登录：
 *   QQ_APP_ID        —— QQ 互联应用 AppID
 *   QQ_APPKEY        —— 应用 Key（QQ 叫 AppKey，注意不是 AppSecret）
 *   QQ_REDIRECT_URI  —— 备案的回调地址，须与开放平台登记一致
 *   MT_SESSION_SECRET—— 会话签名密钥，生产必须设置（缺省用开发密钥并告警）
 *
 * 会话存在 HttpOnly Cookie，内容为 HMAC 签名的 { openid, nickname, avatar, exp }，
 * token 只保留在服务端回调流程中，从不写进 cookie 或日志。
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const COOKIE = "mt_qq_session";
const STATE_COOKIE = "mt_qq_state";
const SESSION_TTL = 30 * 24 * 3600; // 30 天
const STATE_TTL = 10 * 60; // 10 分钟

export interface SessionUser {
  openid: string;
  nickname: string;
  avatar: string;
  exp: number;
}

export interface QQConfig {
  appId: string;
  appKey: string;
  redirectUri: string;
}

export function qqConfig(env: NodeJS.ProcessEnv = process.env): QQConfig | null {
  const appId = (env.QQ_APP_ID ?? "").trim();
  const appKey = (env.QQ_APPKEY ?? "").trim();
  const redirectUri = (env.QQ_REDIRECT_URI ?? "").trim();
  return appId && appKey && redirectUri ? { appId, appKey, redirectUri } : null;
}

/** 登录能力状态：未配置凭据时前端据此给出提示，而不是抛错 */
export function authStatus(env: NodeJS.ProcessEnv = process.env) {
  const cfg = qqConfig(env);
  return {
    configured: Boolean(cfg),
    methods: cfg ? ["qq"] : [],
    hint: cfg
      ? "QQ 登录已就绪"
      : "尚未配置 QQ 登录凭据：请设置 QQ_APP_ID、QQ_APPKEY、QQ_REDIRECT_URI 三个环境变量后重启服务。",
  };
}

async function secret(dir: string): Promise<string> {
  const fromEnv = (process.env.MT_SESSION_SECRET ?? "").trim();
  if (fromEnv) return fromEnv;
  const path = join(dir, ".session-secret");
  try {
    return (await readFile(path, "utf8")).trim();
  } catch {
    const generated = randomBytes(32).toString("hex");
    await mkdir(dir, { recursive: true });
    await writeFile(path, `${generated}\n`, { encoding: "utf8", mode: 0o600 });
    return generated;
  }
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookie(name: string, value: string, maxAge: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
}

export async function readSession(request: Request, dir: string): Promise<SessionUser | null> {
  const token = parseCookies(request.headers.get("cookie"))[COOKIE];
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload, await secret(dir));
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const user = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionUser;
    return user.exp > Date.now() / 1000 ? user : null;
  } catch {
    return null;
  }
}

/** 第一步：生成授权 URL 与一次性 state（state 写入 HttpOnly cookie） */
export function beginQQLogin(cfg: QQConfig): { url: string; setCookie: string } {
  const state = randomBytes(16).toString("hex");
  const url = new URL("https://connect.qq.com/oauth2.0/authorize");
  url.searchParams.set("client_id", cfg.appId);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "get_user_info");
  url.searchParams.set("state", state);
  return { url: url.toString(), setCookie: cookie(STATE_COOKIE, state, STATE_TTL) };
}

/** QQ 回调返回的错误信息（回调 URL 带 error 参数时） */
export function qqCallbackError(params: URLSearchParams): string | null {
  const err = params.get("error");
  if (!err) return null;
  const desc = params.get("error_description") ?? "";
  return `QQ 授权失败：${err}${desc ? ` · ${desc}` : ""}`;
}

/** 校验回调 state，防 CSRF */
export function verifyState(request: Request, params: URLSearchParams): boolean {
  const saved = parseCookies(request.headers.get("cookie"))[STATE_COOKIE];
  const got = params.get("state");
  return Boolean(saved && got && saved === got);
}

/** QQ 令牌交换结果（仅服务端内存中使用） */
export interface QQToken {
  accessToken: string;
  openid: string;
}

/** 第二步：code → access_token → openid。失败抛错，绝不返回假身份。 */
export async function exchangeQQCode(cfg: QQConfig, code: string): Promise<QQToken> {
  const tokenUrl = new URL("https://connect.qq.com/oauth2.0/token");
  tokenUrl.searchParams.set("grant_type", "authorization_code");
  tokenUrl.searchParams.set("client_id", cfg.appId);
  tokenUrl.searchParams.set("client_key", cfg.appKey);
  tokenUrl.searchParams.set("code", code);
  tokenUrl.searchParams.set("redirect_uri", cfg.redirectUri);
  tokenUrl.searchParams.set("fmt", "json");
  const tokenRes = await fetch(tokenUrl);
  if (!tokenRes.ok) throw new Error(`QQ 换取令牌失败（HTTP ${tokenRes.status}）`);
  // QQ 成功时返回 JSON；失败时 errcode 字段非 0
  const tokenBody = (await tokenRes.json()) as Record<string, unknown>;
  if (tokenBody.errcode || !tokenBody.access_token) {
    const msg = String(tokenBody.error_description ?? tokenBody.msg ?? "未知错误");
    throw new Error(`QQ 换取令牌失败：${msg}`);
  }
  const accessToken = String(tokenBody.access_token);

  const meUrl = new URL("https://connect.qq.com/oauth2.0/me");
  meUrl.searchParams.set("access_token", accessToken);
  meUrl.searchParams.set("fmt", "json");
  const meRes = await fetch(meUrl);
  if (!meRes.ok) throw new Error(`QQ 获取 openid 失败（HTTP ${meRes.status}）`);
  const raw = await meRes.text();
  // QQ 的 /me 在非 fmt=json 时返回 callback( {...} );，fmt=json 已是纯 JSON；两种都兼容
  const jsonText = raw.trim().replace(/^callback\(/, "").replace(/\);?$/, "");
  const me = JSON.parse(jsonText) as { openid?: string; errcode?: number };
  if (!me.openid || me.errcode) throw new Error("QQ 获取 openid 失败");
  return { accessToken, openid: me.openid };
}

/** 第三步：拿昵称头像。头像/昵称为可选项，失败不影响登录成立。 */
export async function fetchQQProfile(cfg: QQConfig, token: QQToken): Promise<{ nickname: string; avatar: string }> {
  try {
    const url = new URL("https://graph.qq.com/user/get_user_info");
    url.searchParams.set("access_token", token.accessToken);
    url.searchParams.set("oauth_consumer_key", cfg.appId);
    url.searchParams.set("openid", token.openid);
    const res = await fetch(url);
    if (!res.ok) return { nickname: "", avatar: "" };
    const info = (await res.json()) as Record<string, unknown>;
    return {
      nickname: String(info.nickname ?? ""),
      avatar: String(info.figureurl_qq_2 ?? info.figureurl_qq_1 ?? ""),
    };
  } catch {
    return { nickname: "", avatar: "" };
  }
}

/** 签发 session cookie */
export async function issueSession(user: Omit<SessionUser, "exp">, dir: string): Promise<string> {
  const payload = Buffer.from(
    JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + SESSION_TTL }),
    "utf8",
  ).toString("base64url");
  const value = `${payload}.${sign(payload, await secret(dir))}`;
  return cookie(COOKIE, value, SESSION_TTL);
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}

export function clearStateCookie(): string {
  return `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}

/** 邀请码暂存：从邀请链接发起 QQ 登录时写入，回调落地后消费并清除 */
const INVITE_COOKIE = "mt_qq_invite";

export function inviteCookie(code: string): string {
  return cookie(INVITE_COOKIE, code.toUpperCase().slice(0, 16), 15 * 60);
}

export function clearInviteCookie(): string {
  return `${INVITE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}

export function readInvite(request: Request): string {
  return parseCookies(request.headers.get("cookie"))[INVITE_COOKIE] ?? "";
}
