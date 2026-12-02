/**
 * 数据库连接：一个 pg 连接池 + 一个 drizzle 实例，全进程复用。
 *
 * 连接串只从 DATABASE_URL 读取（Vite / Next 会自动加载 packages/web/.env.local）；
 * 未配置或表未建时只影响用户与钱包接口，工作台其余功能照常可用。
 */
import pg from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { UserError } from "./errors";
import * as schema from "./schema";

const { Pool: PgPool } = pg;

export type Db = NodePgDatabase<typeof schema>;

type Bundle = { pool: pg.Pool; db: Db };

let bundlePromise: Promise<Bundle> | undefined;
let schemaPromise: Promise<void> | undefined;

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new UserError("未配置 DATABASE_URL，请在 packages/web/.env.local 填写 PostgreSQL 连接串", 503);
  return url;
}

function bundle(): Promise<Bundle> {
  bundlePromise ??= (async () => {
    const pool = new PgPool({
      connectionString: databaseUrl(),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on("error", () => {
      // 单个空闲连接异常不应让进程退出；查询侧会拿到错误并返回 503
    });
    return { pool, db: drizzle(pool, { schema }) };
  })().catch((e) => {
    bundlePromise = undefined;
    throw e;
  });
  return bundlePromise;
}

export async function getPool(): Promise<pg.Pool> {
  return (await bundle()).pool;
}

export async function getDb(): Promise<Db> {
  return (await bundle()).db;
}

/**
 * 表结构由 drizzle-kit 迁移负责，这里只做一次「库是否初始化」的探测。
 * 探测成功后会缓存，避免每次请求都打一次库。
 */
export function ensureSchemaReady(): Promise<void> {
  schemaPromise ??= (async () => {
    const db = await getDb();
    await db.execute(sql`select 1 from app_users limit 1`);
  })().catch((e) => {
    schemaPromise = undefined;
    const code = (e as { code?: string }).code;
    if (code === "42P01") {
      throw new UserError("数据库表尚未初始化，请运行 pnpm --filter @milktea/web db:migrate", 503);
    }
    throw e;
  });
  return schemaPromise;
}
