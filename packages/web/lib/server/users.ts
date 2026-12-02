/**
 * PostgreSQL 用户系统底座：密码哈希 / 会话 / 审计。
 *
 * 表结构与迁移由 drizzle-kit 负责（见 lib/server/schema.ts 与 drizzle/），
 * 这里只做查询。连接串只从 DATABASE_URL 读取，未配置时只有用户相关接口报错。
 */
import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { getDb, getPool, ensureSchemaReady } from "./db";
import { UserError } from "./errors";
import { appUsers, userAuditLog, userSessions, type AppUserRow } from "./schema";

export { UserError };

const scrypt = promisify(scryptCb);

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

const SESSION_COOKIE = "mt_session";
const SESSION_DAYS = 7;

/** 兼容旧调用方（credits 模块已改用 getDb/getPool），统一走同一套连接池 */
export const userPool = getPool;

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

export function publicUser(row: AppUserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.displayName,
    role: row.role as Role,
    status: row.status as UserStatus,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
    lastLoginAt: iso(row.lastLoginAt),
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

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hex] = String(stored ?? "").split("$");
  if (scheme !== "scrypt" || !salt || !hex) return false;
  const expected = Buffer.from(hex, "hex");
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function uniqueError(e: unknown): Error {
  const code = (e as { code?: string }).code;
  if (code === "23505") {
    const detail = `${String((e as { detail?: string }).detail ?? "")} ${String((e as { constraint?: string }).constraint ?? "")}`;
    if (detail.includes("email")) return new UserError("邮箱已被使用", 409);
    if (detail.includes("username")) return new UserError("用户名已被使用", 409);
    return new UserError("用户名或邮箱已被使用", 409);
  }
  if (e instanceof UserError) return e;
  return new UserError((e as { message?: string })?.message ?? "数据库操作失败", 500);
}

/** 创建用户：库里还没有人时，第一位自动成为管理员 */
export async function createUser(input: UserInput): Promise<PublicUser> {
  await ensureSchemaReady();
  const db = await getDb();
  try {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(appUsers);
    const role: Role = n === 0 ? "admin" : (input.role ?? "user");
    const hash = await hashPassword(input.password);
    const [row] = await db
      .insert(appUsers)
      .values({
        id: randomUUID(),
        username: input.username,
        email: input.email,
        passwordHash: hash,
        displayName: input.displayName ?? "",
        role,
        status: input.status ?? "active",
      })
      .returning();
    return publicUser(row);
  } catch (e) {
    throw uniqueError(e);
  }
}

export async function findByLogin(login: string): Promise<AppUserRow | undefined> {
  await ensureSchemaReady();
  const db = await getDb();
  const [row] = await db
    .select()
    .from(appUsers)
    .where(or(eq(appUsers.username, login), sql`lower(${appUsers.email}) = lower(${login})`))
    .limit(1);
  return row;
}

export async function findById(id: string): Promise<PublicUser | undefined> {
  assertUuid(id);
  await ensureSchemaReady();
  const db = await getDb();
  const [row] = await db.select().from(appUsers).where(eq(appUsers.id, id));
  return row ? publicUser(row) : undefined;
}

export async function listUsers(opts: {
  q?: string;
  role?: Role;
  status?: UserStatus;
  limit: number;
  offset: number;
}): Promise<{ users: PublicUser[]; total: number; admins: number; disabled: number }> {
  await ensureSchemaReady();
  const db = await getDb();

  const filters: SQL[] = [];
  if (opts.q) {
    const like = `%${opts.q}%`;
    filters.push(
      or(
        sql`${appUsers.username} ilike ${like}`,
        sql`${appUsers.email} ilike ${like}`,
        sql`${appUsers.displayName} ilike ${like}`,
      )!,
    );
  }
  if (opts.role) filters.push(eq(appUsers.role, opts.role));
  if (opts.status) filters.push(eq(appUsers.status, opts.status));
  const where = filters.length ? and(...filters) : undefined;

  const [rows, [totalRow], [adminsRow], [disabledRow]] = await Promise.all([
    db.select().from(appUsers).where(where).orderBy(desc(appUsers.createdAt)).limit(opts.limit).offset(opts.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(appUsers).where(where),
    db.select({ n: sql<number>`count(*)::int` }).from(appUsers).where(eq(appUsers.role, "admin")),
    db.select({ n: sql<number>`count(*)::int` }).from(appUsers).where(eq(appUsers.status, "disabled")),
  ]);

  return {
    users: rows.map(publicUser),
    total: totalRow?.n ?? 0,
    admins: adminsRow?.n ?? 0,
    disabled: disabledRow?.n ?? 0,
  };
}

export async function updateUser(
  id: string,
  patch: Partial<UserInput>,
  actorId: string,
): Promise<PublicUser> {
  assertUuid(id);
  await ensureSchemaReady();
  const db = await getDb();

  const values: Partial<typeof appUsers.$inferInsert> = {};
  if (patch.username !== undefined) values.username = patch.username;
  if (patch.email !== undefined) values.email = patch.email;
  if (patch.displayName !== undefined) values.displayName = patch.displayName;
  if (patch.role !== undefined) values.role = patch.role;
  if (patch.status !== undefined) values.status = patch.status;
  if (patch.password !== undefined) values.passwordHash = await hashPassword(patch.password);
  if (!Object.keys(values).length) throw new UserError("没有需要更新的字段", 400);

  try {
    const [row] = await db
      .update(appUsers)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(appUsers.id, id))
      .returning();
    if (!row) throw new UserError("用户不存在", 404);
    const user = publicUser(row);
    await logAction(actorId, "update", id, Object.keys(patch));
    return user;
  } catch (e) {
    throw uniqueError(e);
  }
}

export async function deleteUser(id: string, actorId: string): Promise<void> {
  assertUuid(id);
  await ensureSchemaReady();
  const db = await getDb();
  const rows = await db.delete(appUsers).where(eq(appUsers.id, id)).returning({ id: appUsers.id });
  if (!rows.length) throw new UserError("用户不存在", 404);
  await logAction(actorId, "delete", id, {});
}

export async function touchLogin(id: string): Promise<void> {
  const db = await getDb();
  await db.update(appUsers).set({ lastLoginAt: new Date() }).where(eq(appUsers.id, id));
}

export async function logAction(actorId: string | null, action: string, targetId: string | null, detail: unknown): Promise<void> {
  const db = await getDb();
  await db.insert(userAuditLog).values({
    actorId,
    action,
    targetId,
    detail: (detail ?? {}) as Record<string, unknown>,
  });
}

export async function listAudit(limit: number): Promise<Array<{ id: string; action: string; actorId: string | null; targetId: string | null; detail: unknown; createdAt: string }>> {
  await ensureSchemaReady();
  const db = await getDb();
  const rows = await db
    .select()
    .from(userAuditLog)
    .orderBy(desc(userAuditLog.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  return rows.map((r) => ({
    id: String(r.id),
    action: r.action,
    actorId: r.actorId,
    targetId: r.targetId,
    detail: r.detail,
    createdAt: iso(r.createdAt)!,
  }));
}

const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export function readSessionToken(request: Request): string | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)mt_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

export function sessionCookie(token: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function createSession(userId: string): Promise<string> {
  await ensureSchemaReady();
  const db = await getDb();
  const token = randomBytes(32).toString("base64url");
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  await db.insert(userSessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + maxAge * 1000),
  });
  return token;
}

export async function sessionUser(request: Request): Promise<PublicUser | undefined> {
  const token = readSessionToken(request);
  if (!token) return undefined;
  await ensureSchemaReady();
  const db = await getDb();
  const [row] = await db
    .select({ user: appUsers })
    .from(userSessions)
    .innerJoin(appUsers, eq(appUsers.id, userSessions.userId))
    .where(
      and(
        eq(userSessions.tokenHash, hashToken(token)),
        sql`${userSessions.expiresAt} > now()`,
        eq(appUsers.status, "active"),
      ),
    );
  if (!row) return undefined;
  db.update(userSessions)
    .set({ lastSeenAt: new Date() })
    .where(eq(userSessions.tokenHash, hashToken(token)))
    .catch(() => {});
  return publicUser(row.user);
}

export async function deleteSession(request: Request): Promise<void> {
  const token = readSessionToken(request);
  if (!token) return;
  const db = await getDb();
  await db.delete(userSessions).where(eq(userSessions.tokenHash, hashToken(token)));
}

export const SESSION_MAX_AGE = SESSION_DAYS * 24 * 60 * 60;
