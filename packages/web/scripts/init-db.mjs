/**
 * 一键初始化 MediaForge 用户系统的 PostgreSQL 环境：
 *   1. 用管理员连接创建 mediaforge 角色与数据库（已存在则跳过）
 *   2. 建表（幂等）
 *   3. 写入 packages/web/.env.local 的 DATABASE_URL
 *   4. 播种首个管理员（未指定密码时随机生成，只打印一次）
 *
 * 用法：pnpm --filter @mediaforge/web db:init
 *   MF_ADMIN_DATABASE_URL=postgresql://postgres:PASS@127.0.0.1:5432/postgres
 *   DATABASE_URL=postgresql://mediaforge:PASS@127.0.0.1:5432/mediaforge   # 可选，覆盖自动生成
 *   MF_ADMIN_EMAIL / MF_ADMIN_PASSWORD / MF_ADMIN_USERNAME               # 可选
 */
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

const ADMIN_URL = process.env.MF_ADMIN_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/postgres";
const DB_NAME = process.env.MF_DB_NAME || "mediaforge";
const DB_USER = process.env.MF_DB_USER || "mediaforge";
const DB_PASS = process.env.MF_DB_PASSWORD || "mediaforge";
const TARGET_URL = process.env.DATABASE_URL || `postgresql://${DB_USER}:${encodeURIComponent(DB_PASS)}@127.0.0.1:5432/${DB_NAME}`;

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

const CREDITS_SCHEMA = `
CREATE TABLE IF NOT EXISTS credit_accounts (
  user_id     uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  balance     integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS credit_ledger (
  id            bigserial PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  delta         integer NOT NULL,
  reason        text NOT NULL,
  balance_after integer NOT NULL,
  ref           text,
  order_id      uuid UNIQUE,
  actor_id      uuid,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user ON credit_ledger(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS credit_packages (
  id          uuid PRIMARY KEY,
  code        varchar(32) NOT NULL UNIQUE,
  name        varchar(64) NOT NULL,
  credits     integer NOT NULL CHECK (credits > 0),
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  description varchar(255) NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','off')),
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS credit_orders (
  id             uuid PRIMARY KEY,
  order_no       varchar(32) NOT NULL UNIQUE,
  user_id        uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  package_id     uuid NOT NULL REFERENCES credit_packages(id),
  package_code   varchar(32) NOT NULL,
  package_name   varchar(64) NOT NULL,
  credits        integer NOT NULL CHECK (credits > 0),
  price_cents    integer NOT NULL CHECK (price_cents >= 0),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','refunded')),
  payment_method text NOT NULL DEFAULT '',
  payment_ref    text NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  paid_at        timestamptz
);
CREATE INDEX IF NOT EXISTS idx_credit_orders_user ON credit_orders(user_id, created_at DESC);
`;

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

async function main() {
  await ensureRoleAndDb();
  writeEnv();
  const client = new Client({ connectionString: TARGET_URL });
  try {
    await client.connect();
    await client.query(SCHEMA);
    await client.query(CREDITS_SCHEMA);
    for (const [code, name, credits, priceCents, description, sortOrder] of SEED_PACKAGES) {
      await client.query(
        `INSERT INTO credit_packages (id, code, name, credits, price_cents, description, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING`,
        [randomUUID(), code, name, credits, priceCents, description, sortOrder],
      );
    }
    console.log("✓ 用户表 / 会话表 / 审计表 / 积分钱包表已就绪");

    const email = (process.env.MF_ADMIN_EMAIL || "admin@mediaforge.local").toLowerCase();
    const username = process.env.MF_ADMIN_USERNAME || "admin";
    const exists = await client.query("SELECT 1 FROM app_users WHERE email = $1 OR username = $2", [email, username]);
    if (!exists.rowCount) {
      const password = process.env.MF_ADMIN_PASSWORD || randomBytes(9).toString("base64url");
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
  console.log("\n完成。启动工作台：pnpm --filter @mediaforge/web dev");
}

main().catch((e) => {
  console.error("初始化失败：", e.message);
  process.exitCode = 1;
});
