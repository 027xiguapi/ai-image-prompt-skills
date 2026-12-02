/**
 * API 密钥：给外部程序通过 /v1 接口调用平台的图像生成能力。
 *
 * 约定：
 *   - 明文形如 sk-mt-xxxxxxxx…，只在创建时返回一次，库里只留 SHA-256 摘要
 *   - 一把 key 绑一个账号，计费走该账号的积分钱包
 *   - 吊销即刻生效（保留记录，便于审计）
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { ensureSchemaReady, getDb } from "./db";
import { UserError } from "./errors";
import { apiKeys, appUsers, creditAccounts, type ApiKeyRow } from "./schema";

export const KEY_PREFIX = "sk-mt-";

export type ApiKeyPublic = {
  id: string;
  name: string;
  prefix: string;
  requestCount: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

function toPublic(row: ApiKeyRow): ApiKeyPublic {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    requestCount: row.requestCount,
    lastUsedAt: iso(row.lastUsedAt),
    revokedAt: iso(row.revokedAt),
    createdAt: iso(row.createdAt)!,
  };
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** 新建密钥；返回的明文只在这里出现一次 */
export async function createKey(userId: string, name?: string): Promise<{ key: ApiKeyPublic; secret: string }> {
  await ensureSchemaReady();
  const label = (name ?? "").trim().slice(0, 48) || "默认密钥";
  const secret = `${KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
  const db = await getDb();
  const [row] = await db
    .insert(apiKeys)
    .values({
      id: randomUUID(),
      userId,
      name: label,
      prefix: secret.slice(0, 14),
      keyHash: sha256(secret),
    })
    .returning();
  return { key: toPublic(row), secret };
}

export async function listKeys(userId: string): Promise<ApiKeyPublic[]> {
  await ensureSchemaReady();
  const db = await getDb();
  const rows = await db.select().from(apiKeys).where(eq(apiKeys.userId, userId)).orderBy(desc(apiKeys.createdAt));
  return rows.map(toPublic);
}

export async function revokeKey(userId: string, id: string): Promise<ApiKeyPublic> {
  await ensureSchemaReady();
  const db = await getDb();
  const [row] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .returning();
  if (!row) throw new UserError("密钥不存在或已吊销", 404);
  return toPublic(row);
}

export type AuthedKey = {
  keyId: string;
  userId: string;
  username: string;
  status: string;
  balance: number;
};

/** 校验 Bearer 明文 → 密钥与账号信息；失败返回 null（调用方统一回 401） */
export async function authenticateKey(secret: string): Promise<AuthedKey | null> {
  if (!secret.startsWith(KEY_PREFIX)) return null;
  await ensureSchemaReady();
  const db = await getDb();
  const [row] = await db
    .select({
      keyId: apiKeys.id,
      userId: apiKeys.userId,
      username: appUsers.username,
      status: appUsers.status,
      balance: creditAccounts.balance,
    })
    .from(apiKeys)
    .innerJoin(appUsers, eq(appUsers.id, apiKeys.userId))
    .leftJoin(creditAccounts, eq(creditAccounts.userId, apiKeys.userId))
    .where(and(eq(apiKeys.keyHash, sha256(secret)), isNull(apiKeys.revokedAt)));
  if (!row) return null;
  if (row.status !== "active") return null;
  // 使用计数与最近调用时间：失败不影响鉴权
  await db
    .update(apiKeys)
    .set({ requestCount: sql`${apiKeys.requestCount} + 1`, lastUsedAt: new Date() })
    .where(eq(apiKeys.id, row.keyId))
    .catch(() => undefined);
  return { keyId: row.keyId, userId: row.userId, username: row.username, status: row.status, balance: row.balance ?? 0 };
}
