/**
 * 数据库结构的唯一真源（drizzle-orm）。
 *
 * 改表流程：改这里 → `pnpm --filter @milktea/web db:generate` 生成迁移 →
 * `db:migrate` 应用。原先写在 init-db.mjs / users.ts / credits-pg.ts 里的
 * CREATE TABLE 文本已并入本文件，不要再在运行时建表。
 */
import { sql } from "drizzle-orm";
import {
  bigserial,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/** 用户表：库里还没有用户时，第一个注册者自动成为管理员 */
export const appUsers = pgTable(
  "app_users",
  {
    id: uuid("id").primaryKey(),
    username: varchar("username", { length: 32 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: varchar("display_name", { length: 64 }).notNull().default(""),
    role: text("role").notNull().default("user"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("app_users_username_key").on(t.username),
    uniqueIndex("app_users_email_key").on(t.email),
    check("app_users_role_check", sql`${t.role} in ('admin','user')`),
    check("app_users_status_check", sql`${t.status} in ('active','disabled')`),
  ],
);

/** 会话表：只存 token 的 SHA-256 摘要，7 天过期 */
export const userSessions = pgTable(
  "user_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_user_sessions_user").on(t.userId)],
);

/** 审计日志：只记动作与目标，不记密码等敏感内容 */
export const userAuditLog = pgTable(
  "user_audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorId: uuid("actor_id"),
    action: text("action").notNull(),
    targetId: uuid("target_id"),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_user_audit_created").on(t.createdAt.desc())],
);

/** 积分账户：余额不允许为负，扣费靠条件更新保证 */
export const creditAccounts = pgTable(
  "credit_accounts",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    balance: integer("balance").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("credit_accounts_balance_check", sql`${t.balance} >= 0`)],
);

/** 积分流水：每笔变动留一条，balance_after 便于对账 */
export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    ref: text("ref"),
    orderId: uuid("order_id").unique("credit_ledger_order_id_key"),
    actorId: uuid("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_credit_ledger_user").on(t.userId, t.createdAt.desc())],
);

/** 积分套餐：售卖单位，price_cents 以分为单位 */
export const creditPackages = pgTable(
  "credit_packages",
  {
    id: uuid("id").primaryKey(),
    code: varchar("code", { length: 32 }).notNull().unique("credit_packages_code_key"),
    name: varchar("name", { length: 64 }).notNull(),
    credits: integer("credits").notNull(),
    priceCents: integer("price_cents").notNull(),
    description: varchar("description", { length: 255 }).notNull().default(""),
    status: text("status").notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("credit_packages_credits_check", sql`${t.credits} > 0`),
    check("credit_packages_price_cents_check", sql`${t.priceCents} >= 0`),
    check("credit_packages_status_check", sql`${t.status} in ('active','off')`),
  ],
);

/** 订单：下单时把套餐快照进来，套餐改价不影响历史订单 */
export const creditOrders = pgTable(
  "credit_orders",
  {
    id: uuid("id").primaryKey(),
    orderNo: varchar("order_no", { length: 32 }).notNull().unique("credit_orders_order_no_key"),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    packageId: uuid("package_id")
      .notNull()
      .references(() => creditPackages.id),
    packageCode: varchar("package_code", { length: 32 }).notNull(),
    packageName: varchar("package_name", { length: 64 }).notNull(),
    credits: integer("credits").notNull(),
    priceCents: integer("price_cents").notNull(),
    status: text("status").notNull().default("pending"),
    paymentMethod: text("payment_method").notNull().default(""),
    paymentRef: text("payment_ref").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_credit_orders_user").on(t.userId, t.createdAt.desc()),
    check("credit_orders_credits_check", sql`${t.credits} > 0`),
    check("credit_orders_price_cents_check", sql`${t.priceCents} >= 0`),
    check("credit_orders_status_check", sql`${t.status} in ('pending','paid','cancelled','refunded')`),
  ],
);

/**
 * 用户 API 密钥：给外部程序调 /v1 接口用。
 * 只存 SHA-256 摘要，明文在创建时返回一次；prefix 用于在列表里认出是哪一把。
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 48 }).notNull().default("default"),
    prefix: varchar("prefix", { length: 24 }).notNull(),
    keyHash: text("key_hash").notNull(),
    requestCount: integer("request_count").notNull().default(0),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_keys_hash_key").on(t.keyHash), index("idx_api_keys_user").on(t.userId)],
);

export type AppUserRow = typeof appUsers.$inferSelect;
export type ApiKeyRow = typeof apiKeys.$inferSelect;
export type UserSessionRow = typeof userSessions.$inferSelect;
export type CreditAccountRow = typeof creditAccounts.$inferSelect;
export type CreditLedgerRow = typeof creditLedger.$inferSelect;
export type CreditPackageRow = typeof creditPackages.$inferSelect;
export type CreditOrderRow = typeof creditOrders.$inferSelect;
