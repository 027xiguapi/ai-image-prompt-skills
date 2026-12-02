/**
 * 一键初始化 MilkTea 的 PostgreSQL 环境：
 *   1. 用管理员连接创建 milktea 角色与数据库（已存在则跳过）
 *   2. 写入 packages/web/.env.local 的 DATABASE_URL
 *   3. 跑 drizzle-kit 迁移建表（表结构真源在 lib/server/schema.ts）
 *   4. 播种积分套餐与首个管理员（未指定密码时随机生成，只打印一次）
 *
 * 用法：pnpm --filter @milktea/web db:init
 *   MT_ADMIN_DATABASE_URL=postgresql://postgres:PASS@127.0.0.1:5432/postgres
 *   DATABASE_URL=postgresql://milktea:PASS@127.0.0.1:5432/milktea   # 可选，覆盖自动生成
 *   MT_ADMIN_EMAIL / MT_ADMIN_PASSWORD / MT_ADMIN_USERNAME                # 可选
 */
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID, scrypt as scryptCb } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";

const scrypt = promisify(scryptCb);
const { Client } = pg;
const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(HERE, "..");
const ENV_FILE = join(WEB_DIR, ".env.local");
const DRIZZLE_KIT = join(WEB_DIR, "node_modules", "drizzle-kit", "bin.cjs");

const ADMIN_URL = process.env.MT_ADMIN_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
const DB_NAME = process.env.MT_DB_NAME || "milktea";
const DB_USER = process.env.MT_DB_USER || "milktea";
const DB_PASS = process.env.MT_DB_PASSWORD || "milktea";
const TARGET_URL = process.env.DATABASE_URL || `postgresql://${DB_USER}:${encodeURIComponent(DB_PASS)}@127.0.0.1:5432/${DB_NAME}`;

const SEED_PACKAGES = [
  ["trial", "体验包", 100, 990, "试水创作，约 50 次生成", 10],
  ["standard", "标准包", 500, 3900, "常用之选，约 250 次生成", 20],
  ["value", "超值包", 1200, 7900, "多送 200，约 600 次生成", 30],
  ["pro", "专业包", 3000, 16900, "批量创作，约 1500 次生成", 40],
];

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

async function ensureRoleAndDb() {
  const admin = new Client({ connectionString: ADMIN_URL });
  try {
    await admin.connect();
    const role = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [DB_USER]);
    if (!role.rowCount) {
      await admin.query(`CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_PASS.replaceAll("'", "''")}'`);
      console.log(`✓ 创建角色 ${DB_USER}`);
    }
    const db = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB_NAME]);
    if (!db.rowCount) {
      await admin.query(`CREATE DATABASE ${DB_NAME} OWNER ${DB_USER}`);
      console.log(`✓ 创建数据库 ${DB_NAME}`);
    } else {
      await admin.query(`ALTER DATABASE ${DB_NAME} OWNER TO ${DB_USER}`).catch(() => {});
    }
  } finally {
    await admin.end();
  }
}

function writeEnv() {
  const old = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
  const line = `DATABASE_URL=${TARGET_URL}`;
  if (/^DATABASE_URL=/m.test(old)) {
    const next = old.replace(/^DATABASE_URL=.*$/m, line);
    if (next !== old) writeFileSync(ENV_FILE, next, "utf8");
  } else {
    writeFileSync(ENV_FILE, `${old.trimEnd() ? `${old.trimEnd()}\n` : ""}${line}\n`, "utf8");
  }
  console.log(`✓ 写入 ${ENV_FILE}`);
}

/** 跑 drizzle-kit migrate，把 drizzle/ 下的迁移应用到当前库 */
function runMigrations() {
  const res = spawnSync(process.execPath, [DRIZZLE_KIT, "migrate"], {
    cwd: WEB_DIR,
    env: { ...process.env, DATABASE_URL: TARGET_URL },
    encoding: "utf8",
  });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`.trim();
  if (res.status !== 0) throw new Error(`drizzle-kit migrate 失败：\n${output}`);
  if (output) console.log(output);
  console.log("✓ 数据库表结构已按 drizzle 迁移对齐");
}

async function main() {
  await ensureRoleAndDb();
  writeEnv();
  runMigrations();

  const client = new Client({ connectionString: TARGET_URL });
  try {
    await client.connect();
    for (const [code, name, credits, priceCents, description, sortOrder] of SEED_PACKAGES) {
      await client.query(
        `INSERT INTO credit_packages (id, code, name, credits, price_cents, description, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING`,
        [randomUUID(), code, name, credits, priceCents, description, sortOrder],
      );
    }
    console.log("✓ 积分套餐已就绪");

    const email = (process.env.MT_ADMIN_EMAIL || "admin@milktea.local").toLowerCase();
    const username = process.env.MT_ADMIN_USERNAME || "admin";
    const exists = await client.query("SELECT 1 FROM app_users WHERE email = $1 OR username = $2", [email, username]);
    if (!exists.rowCount) {
      const password = process.env.MT_ADMIN_PASSWORD || randomBytes(9).toString("base64url");
      await client.query(
        `INSERT INTO app_users (id, username, email, password_hash, display_name, role, status)
         VALUES ($1,$2,$3,$4,$5,'admin','active')`,
        [randomUUID(), username, email, await hashPassword(password), "系统管理员"],
      );
      const note = `# 初始管理员 ${email} / ${password}（首次登录后请立即修改）\n`;
      if (existsSync(ENV_FILE)) {
        const old = readFileSync(ENV_FILE, "utf8");
        if (!old.includes(note)) writeFileSync(ENV_FILE, `${old.trimEnd()}\n${note}`, "utf8");
      }
      console.log(`✓ 创建管理员 ${email} / ${password}`);
      console.log("  ⚠ 请首次登录后立即修改密码");
    } else {
      console.log(`✓ 管理员 ${email} 已存在，跳过播种`);
    }
  } finally {
    await client.end();
  }
  console.log("\n完成。启动工作台：pnpm --filter @milktea/web dev");
}

main().catch((e) => {
  console.error("初始化失败：", e.message);
  process.exitCode = 1;
});
