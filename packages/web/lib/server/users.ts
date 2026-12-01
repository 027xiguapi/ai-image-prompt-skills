/**
 * PostgreSQL 用户系统底座：连接池 / 表结构 / 密码哈希 / 会话 / 审计。
 *
 * 连接串只从 DATABASE_URL 读取（Next 会自动加载 packages/web/.env.local），
 * 源码里不放任何账号密码；未配置时只有用户相关接口报错，其余工作台接口照常可用。
 */
import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
import type { Pool } from "pg";

const scrypt = promisify(scryptCb);
const { Pool: PgPool } = pg;

export type Role = "admin" | "user";
export type UserStatus = "active" | "disabled";

export type PublicUser = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: Role;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
};

type UserRow = {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: Role;
  status: UserStatus;
  created_at: Date;
  updated_at: Date;
  last_login_at: Date | null;
};

export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "UserError";
    this.status = status;
  }
}

const SESSION_COOKIE = "mf_session";
const SESSION_DAYS = 7;

let poolPromise: Promise<Pool> | undefined;

function databaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new UserError("未配置 DATABASE_URL，请在 packages/web/.env.local 填写 PostgreSQL 连接串", 503);
  return url;
}

export function userPool(): Promise<Pool> {
  return (poolPromise ??= (async () => {
    const pool = new PgPool({
      connectionString: databaseUrl(),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on("error", () => {
      // 单个连接异常不应让整个进程退出；查询侧会拿到错误并返回 503
    });
    return pool;
  })());
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS app_users (
  id            uuid PRIMARY KEY,
  username      varchar(32)  NOT NULL UNIQUE,
  email         varchar(255) NOT NULL UNIQUE,
  password_hash text         NOT NULL,
  display_name  varchar(64)  NOT NULL DEFAULT '',
  role          text         NOT NULL DEFAULT 'user'  CHECK (role IN ('admin','user')),
  status        text         NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash   text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
CREATE TABLE IF NOT EXISTS user_audit_log (
  id         bigserial PRIMARY KEY,
  actor_id   uuid,
  action     text NOT NULL,
  target_id  uuid,
  detail     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_audit_created ON user_audit_log(created_at DESC);
`;

let schemaPromise: Promise<void> | undefined;

/** 建表是幂等的，且只在第一次访问用户接口时执行 */
export function ensureSchema(): Promise<void> {
  return (schemaPromise ??= (async () => {
    const pool = await userPool();
    await pool.query(SCHEMA);
  })().catch((e) => {
    schemaPromise = undefined;
    throw e;
  }));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hex] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hex) return false;
  const expected = Buffer.from(hex, "hex");
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

export function publicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
    lastLoginAt: iso(row.last_login_at),
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(id: string): void {
  if (!UUID_RE.test(id)) throw new UserError("用户编号格式不正确", 400);
}

export type UserInput = {
  username: string;
  email: string;
  password: string;
  displayName?: string;
  role?: Role;
  status?: UserStatus;
};

export function normalizeUserInput(body: Record<string, unknown>, partial = false): Partial<UserInput> {
  const out: Partial<UserInput> = {};
  const text = (key: string): string | undefined => {
    const v = body[key];
    if (v === undefined) return undefined;
    if (typeof v !== "string") throw new UserError(`${key} 必须是字符串`, 400);
    return v.trim();
  };
  const username = text("username");
  if (username !== undefined || !partial) {
    if (!username || username.length > 32 || !/^[\w\u4e00-\u9fa5.-]+$/.test(username)) {
      throw new UserError("用户名需为 1–32 位中英文、数字、点、下划线或连字符", 400);
    }
    out.username = username;
  }
  const email = text("email");
  if (email !== undefined || !partial) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? "") || (email ?? "").length > 255) {
      throw new UserError("邮箱格式不正确", 400);
    }
    out.email = email!.toLowerCase();
  }
  const password = text("password");
  if (password !== undefined || !partial) {
    if (!password || password.length < 8 || password.length > 128) {
      throw new UserError("密码长度需为 8–128 位", 400);
    }
    out.password = password;
  }
  const displayName = text("displayName");
  if (displayName !== undefined) {
    if (displayName.length > 64) throw new UserError("显示名不能超过 64 字", 400);
    out.displayName = displayName;
  }
  const role = body.role;
  if (role !== undefined) {
    if (role !== "admin" && role !== "user") throw new UserError("角色只能是 admin 或 user", 400);
    out.role = role;
  }
  const status = body.status;
  if (status !== undefined) {
    if (status !== "active" && status !== "disabled") throw new UserError("状态只能是 active 或 disabled", 400);
    out.status = status;
  }
  return out;
}

function uniqueError(e: unknown): Error {
  const code = (e as { code?: string }).code;
  if (code === "23505") {
    const detail = String((e as { detail?: string }).detail ?? "");
    if (detail.includes("email")) return new UserError("邮箱已被使用", 409);
    if (detail.includes("username")) return new UserError("用户名已被使用", 409);
    return new UserError("用户名或邮箱已被使用", 409);
  }
  if (e instanceof UserError) return e;
  return new UserError((e as { message?: string })?.message ?? "数据库操作失败", 500);
}

/** 创建用户：库里还没有人时，第一位自动成为管理员 */
export async function createUser(input: UserInput): Promise<PublicUser> {
  await ensureSchema();
  const pool = await userPool();
  try {
    const first = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM app_users");
    const role: Role = first.rows[0]?.n === 0 ? "admin" : (input.role ?? "user");
    const hash = await hashPassword(input.password);
    const result = await pool.query<UserRow>(
      `INSERT INTO app_users (id, username, email, password_hash, display_name, role, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [randomUUID(), input.username, input.email, hash, input.displayName ?? "", role, input.status ?? "active"],
    );
    return publicUser(result.rows[0]);
  } catch (e) {
    throw uniqueError(e);
  }
}

export async function findByLogin(login: string): Promise<(UserRow & { password_hash: string }) | undefined> {
  await ensureSchema();
  const pool = await userPool();
  const result = await pool.query<UserRow & { password_hash: string }>(
    "SELECT * FROM app_users WHERE username = $1 OR lower(email) = lower($1) LIMIT 1",
    [login],
  );
  return result.rows[0];
}

export async function findById(id: string): Promise<PublicUser | undefined> {
  assertUuid(id);
  await ensureSchema();
  const pool = await userPool();
  const result = await pool.query<UserRow>("SELECT * FROM app_users WHERE id = $1", [id]);
  return result.rows[0] ? publicUser(result.rows[0]) : undefined;
}

export async function listUsers(opts: {
  q?: string;
  role?: Role;
  status?: UserStatus;
  limit: number;
  offset: number;
}): Promise<{ users: PublicUser[]; total: number; admins: number; disabled: number }> {
  await ensureSchema();
  const pool = await userPool();
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.q) {
    args.push(`%${opts.q}%`);
    where.push(`(username ILIKE $${args.length} OR email ILIKE $${args.length} OR display_name ILIKE $${args.length})`);
  }
  if (opts.role) {
    args.push(opts.role);
    where.push(`role = $${args.length}`);
  }
  if (opts.status) {
    args.push(opts.status);
    where.push(`status = $${args.length}`);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows, total, admins, disabled] = await Promise.all([
    pool.query<UserRow>(`SELECT * FROM app_users ${clause} ORDER BY created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [
      ...args,
      opts.limit,
      opts.offset,
    ]),
    pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM app_users ${clause}`, args),
    pool.query<{ n: number }>("SELECT count(*)::int AS n FROM app_users WHERE role = 'admin'"),
    pool.query<{ n: number }>("SELECT count(*)::int AS n FROM app_users WHERE status = 'disabled'"),
  ]);
  return {
    users: rows.rows.map(publicUser),
    total: total.rows[0]?.n ?? 0,
    admins: admins.rows[0]?.n ?? 0,
    disabled: disabled.rows[0]?.n ?? 0,
  };
}

export async function updateUser(
  id: string,
  patch: Partial<UserInput>,
  actorId: string,
): Promise<PublicUser> {
  assertUuid(id);
  await ensureSchema();
  const pool = await userPool();
  const sets: string[] = [];
  const args: unknown[] = [];
  const add = (column: string, value: unknown) => {
    args.push(value);
    sets.push(`${column} = $${args.length}`);
  };
  if (patch.username !== undefined) add("username", patch.username);
  if (patch.email !== undefined) add("email", patch.email);
  if (patch.displayName !== undefined) add("display_name", patch.displayName);
  if (patch.role !== undefined) add("role", patch.role);
  if (patch.status !== undefined) add("status", patch.status);
  if (patch.password !== undefined) add("password_hash", await hashPassword(patch.password));
  if (!sets.length) throw new UserError("没有需要更新的字段", 400);
  args.push(id);
  try {
    const result = await pool.query<UserRow>(
      `UPDATE app_users SET ${sets.join(", ")}, updated_at = now() WHERE id = $${args.length} RETURNING *`,
      args,
    );
    if (!result.rows[0]) throw new UserError("用户不存在", 404);
    const user = publicUser(result.rows[0]);
    await logAction(actorId, "update", id, Object.keys(patch));
    return user;
  } catch (e) {
    throw uniqueError(e);
  }
}

export async function deleteUser(id: string, actorId: string): Promise<void> {
  assertUuid(id);
  await ensureSchema();
  const pool = await userPool();
  const result = await pool.query("DELETE FROM app_users WHERE id = $1", [id]);
  if (!result.rowCount) throw new UserError("用户不存在", 404);
  await logAction(actorId, "delete", id, {});
}

export async function touchLogin(id: string): Promise<void> {
  const pool = await userPool();
  await pool.query("UPDATE app_users SET last_login_at = now() WHERE id = $1", [id]);
}

export async function logAction(actorId: string | null, action: string, targetId: string | null, detail: unknown): Promise<void> {
  const pool = await userPool();
  await pool.query(
    "INSERT INTO user_audit_log (actor_id, action, target_id, detail) VALUES ($1,$2,$3,$4::jsonb)",
    [actorId, action, targetId, JSON.stringify(detail ?? {})],
  );
}

export async function listAudit(limit: number): Promise<Array<{ id: string; action: string; actorId: string | null; targetId: string | null; detail: unknown; createdAt: string }>> {
  await ensureSchema();
  const pool = await userPool();
  const result = await pool.query<{ id: string; action: string; actor_id: string | null; target_id: string | null; detail: unknown; created_at: Date }>(
    "SELECT * FROM user_audit_log ORDER BY created_at DESC LIMIT $1",
    [Math.min(Math.max(limit, 1), 100)],
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    action: r.action,
    actorId: r.actor_id,
    targetId: r.target_id,
    detail: r.detail,
    createdAt: iso(r.created_at)!,
  }));
}

const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export function readSessionToken(request: Request): string | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)mf_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

export function sessionCookie(token: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function createSession(userId: string): Promise<string> {
  await ensureSchema();
  const pool = await userPool();
  const token = randomBytes(32).toString("base64url");
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  await pool.query(
    `INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + interval '${maxAge} seconds')`,
    [hashToken(token), userId],
  );
  return token;
}

export async function sessionUser(request: Request): Promise<PublicUser | undefined> {
  const token = readSessionToken(request);
  if (!token) return undefined;
  await ensureSchema();
  const pool = await userPool();
  const result = await pool.query<UserRow>(
    `SELECT u.* FROM user_sessions s JOIN app_users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'active'`,
    [hashToken(token)],
  );
  if (!result.rows[0]) return undefined;
  pool.query("UPDATE user_sessions SET last_seen_at = now() WHERE token_hash = $1", [hashToken(token)]).catch(() => {});
  return publicUser(result.rows[0]);
}

export async function deleteSession(request: Request): Promise<void> {
  const token = readSessionToken(request);
  if (!token) return;
  const pool = await userPool();
  await pool.query("DELETE FROM user_sessions WHERE token_hash = $1", [hashToken(token)]);
}

export const SESSION_MAX_AGE = SESSION_DAYS * 24 * 60 * 60;
