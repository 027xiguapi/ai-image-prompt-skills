/**
 * PostgreSQL 积分钱包：账户 / 流水 / 积分包 / 订单。
 *
 * 与 QQ 那套 studio/accounts.json 的本地积分并存：
 *   - 账号密码登录（mt_session）走这里的 PG 积分
 *   - QQ 登录（mt_qq_session）仍走 CreditsStore
 * 余额变动保留单条 SQL 的 CTE 写法（drizzle sql 模板），保证并发下不会扣成负数。
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { ensureSchemaReady, getDb } from "./db";
import { UserError } from "./errors";
import {
  appUsers,
  creditAccounts,
  creditLedger,
  creditOrders,
  creditPackages,
  type CreditAccountRow,
  type CreditLedgerRow,
  type CreditOrderRow,
  type CreditPackageRow,
} from "./schema";

export type PackageStatus = "active" | "off";
export type OrderStatus = "pending" | "paid" | "cancelled" | "refunded";

/** 新账号注册赠送积分 */
export const INITIAL_CREDITS = 100;

const SEED_PACKAGES = [
  { code: "trial", name: "体验包", credits: 100, priceCents: 990, description: "试水创作，约 50 次生成", sortOrder: 10 },
  { code: "standard", name: "标准包", credits: 500, priceCents: 3900, description: "常用之选，约 250 次生成", sortOrder: 20 },
  { code: "value", name: "超值包", credits: 1200, priceCents: 7900, description: "多送 200，约 600 次生成", sortOrder: 30 },
  { code: "pro", name: "专业包", credits: 3000, priceCents: 16900, description: "批量创作，约 1500 次生成", sortOrder: 40 },
];

let ready: Promise<void> | undefined;

/** 探测表结构 + 幂等播种套餐（建表由 drizzle-kit 迁移负责） */
export async function ensureCreditsSchema(): Promise<void> {
  return (ready ??= (async () => {
    await ensureSchemaReady();
    const db = await getDb();
    await db
      .insert(creditPackages)
      .values(SEED_PACKAGES.map((p) => ({ id: randomUUID(), ...p })))
      .onConflictDoNothing({ target: creditPackages.code });
  })().catch((e) => {
    ready = undefined;
    throw e;
  }));
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);
const yuan = (cents: number): string => `¥${(cents / 100).toFixed(2)}`;
export const formatPrice = yuan;

// ---------------- 账户 / 流水 ----------------

export type Account = { userId: string; balance: number; createdAt: string; updatedAt: string };

function toAccount(row: CreditAccountRow): Account {
  return {
    userId: row.userId,
    balance: row.balance,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
  };
}

export async function accountOf(userId: string): Promise<Account | null> {
  await ensureCreditsSchema();
  const db = await getDb();
  const [row] = await db.select().from(creditAccounts).where(eq(creditAccounts.userId, userId));
  return row ? toAccount(row) : null;
}

/** 首次访问时开户并入账赠送积分；已开户则原样返回 */
export async function ensureAccount(userId: string): Promise<Account> {
  await ensureCreditsSchema();
  const db = await getDb();
  await db.execute(sql`
    with ins as (
      insert into credit_accounts (user_id, balance) values (${userId}, ${INITIAL_CREDITS})
      on conflict (user_id) do nothing returning user_id
    )
    insert into credit_ledger (user_id, delta, reason, balance_after)
    select user_id, ${INITIAL_CREDITS}, '注册赠送', ${INITIAL_CREDITS} from ins
  `);
  return (await accountOf(userId))!;
}

export type LedgerItem = {
  id: string;
  userId: string;
  delta: number;
  reason: string;
  balanceAfter: number;
  ref: string | null;
  orderId: string | null;
  actorId: string | null;
  createdAt: string;
};

function toLedger(row: CreditLedgerRow): LedgerItem {
  return {
    id: String(row.id),
    userId: row.userId,
    delta: row.delta,
    reason: row.reason,
    balanceAfter: row.balanceAfter,
    ref: row.ref,
    orderId: row.orderId,
    actorId: row.actorId,
    createdAt: iso(row.createdAt)!,
  };
}

export async function listLedger(opts: { userId?: string; limit: number; offset: number }): Promise<{ items: LedgerItem[]; total: number }> {
  await ensureCreditsSchema();
  const db = await getDb();
  const where = opts.userId ? eq(creditLedger.userId, opts.userId) : undefined;
  const [rows, [count]] = await Promise.all([
    db
      .select()
      .from(creditLedger)
      .where(where)
      .orderBy(desc(creditLedger.createdAt), desc(creditLedger.id))
      .limit(opts.limit)
      .offset(opts.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(creditLedger).where(where),
  ]);
  return { items: rows.map(toLedger), total: count?.n ?? 0 };
}

/** 原子加减积分：delta 为负时余额不足会返回 null（不会扣成负数） */
export async function adjustCredits(opts: {
  userId: string;
  delta: number;
  reason: string;
  ref?: string;
  actorId?: string;
  orderId?: string;
}): Promise<Account | null> {
  await ensureCreditsSchema();
  if (!Number.isInteger(opts.delta) || opts.delta === 0) throw new UserError("积分变动必须是非零整数", 400);
  const db = await getDb();
  const { rows } = await db.execute(sql`
    with upd as (
      update credit_accounts set balance = balance + ${opts.delta}, updated_at = now()
      where user_id = ${opts.userId} and balance + ${opts.delta} >= 0
      returning user_id, balance
    )
    insert into credit_ledger (user_id, delta, reason, balance_after, ref, actor_id, order_id)
    select user_id, ${opts.delta}, ${opts.reason}, balance, ${opts.ref ?? null}, ${opts.actorId ?? null}, ${opts.orderId ?? null} from upd
    returning balance_after as balance
  `);
  if (!rows.length) return null; // 余额不足或账户不存在
  return accountOf(opts.userId);
}

/** 生成类接口扣费 */
export async function chargeGeneration(userId: string, cost: number, route: string, ref?: string): Promise<boolean> {
  await ensureAccount(userId);
  const account = await adjustCredits({ userId, delta: -cost, reason: `${route} 生成消耗`, ref: ref ?? route });
  return Boolean(account);
}

// ---------------- 积分包 ----------------

export type CreditPackage = {
  id: string;
  code: string;
  name: string;
  credits: number;
  priceCents: number;
  priceLabel: string;
  description: string;
  status: PackageStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

function toPackage(row: CreditPackageRow): CreditPackage {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    credits: row.credits,
    priceCents: row.priceCents,
    priceLabel: yuan(row.priceCents),
    description: row.description,
    status: row.status as PackageStatus,
    sortOrder: row.sortOrder,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
  };
}

export async function listPackages(onlyActive: boolean): Promise<CreditPackage[]> {
  await ensureCreditsSchema();
  const db = await getDb();
  const rows = await db
    .select()
    .from(creditPackages)
    .where(onlyActive ? eq(creditPackages.status, "active") : undefined)
    .orderBy(creditPackages.sortOrder, creditPackages.createdAt);
  return rows.map(toPackage);
}

export async function findPackage(code: string): Promise<CreditPackage | null> {
  await ensureCreditsSchema();
  const db = await getDb();
  const [row] = await db.select().from(creditPackages).where(eq(creditPackages.code, code));
  return row ? toPackage(row) : null;
}

export function normalizePackage(body: Record<string, unknown>, partial = false): Partial<Omit<CreditPackage, "id" | "priceLabel" | "createdAt" | "updatedAt">> {
  const text = (k: string): string | undefined => {
    const v = body[k];
    if (v === undefined) return undefined;
    if (typeof v !== "string") throw new UserError(`${k} 必须是字符串`, 400);
    return v.trim();
  };
  const num = (k: string): number | undefined => {
    const v = body[k];
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isInteger(n)) throw new UserError(`${k} 必须是整数`, 400);
    return n;
  };
  const out: Record<string, unknown> = {};
  const code = text("code");
  if (code !== undefined || !partial) {
    if (!code || !/^[a-z0-9_-]{2,32}$/.test(code)) throw new UserError("编码需为 2–32 位小写字母、数字、下划线或连字符", 400);
    out.code = code;
  }
  const name = text("name");
  if (name !== undefined || !partial) {
    if (!name || name.length > 64) throw new UserError("名称需为 1–64 字", 400);
    out.name = name;
  }
  const credits = num("credits");
  if (credits !== undefined || !partial) {
    if (credits === undefined || credits <= 0 || credits > 1_000_000) throw new UserError("积分数需为 1–1000000", 400);
    out.credits = credits;
  }
  const priceCents = num("priceCents");
  if (priceCents !== undefined || !partial) {
    if (priceCents === undefined || priceCents < 0 || priceCents > 100_000_000) throw new UserError("价格（分）需为 0–100000000", 400);
    out.priceCents = priceCents;
  }
  const description = text("description");
  if (description !== undefined) {
    if (description.length > 255) throw new UserError("描述不能超过 255 字", 400);
    out.description = description;
  }
  const status = body.status;
  if (status !== undefined) {
    if (status !== "active" && status !== "off") throw new UserError("状态只能是 active 或 off", 400);
    out.status = status;
  }
  const sortOrder = num("sortOrder");
  if (sortOrder !== undefined) out.sortOrder = sortOrder;
  return out as ReturnType<typeof normalizePackage>;
}

export async function createPackage(input: ReturnType<typeof normalizePackage>): Promise<CreditPackage> {
  await ensureCreditsSchema();
  const db = await getDb();
  try {
    const [row] = await db
      .insert(creditPackages)
      .values({
        id: randomUUID(),
        code: input.code!,
        name: input.name!,
        credits: input.credits!,
        priceCents: input.priceCents!,
        description: input.description ?? "",
        status: input.status ?? "active",
        sortOrder: input.sortOrder ?? 0,
      })
      .returning();
    return toPackage(row);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new UserError("套餐编码已存在", 409);
    throw e;
  }
}

export async function updatePackage(code: string, patch: ReturnType<typeof normalizePackage>): Promise<CreditPackage> {
  await ensureCreditsSchema();
  const values: Partial<typeof creditPackages.$inferInsert> = {};
  if (patch.code !== undefined) values.code = patch.code;
  if (patch.name !== undefined) values.name = patch.name;
  if (patch.credits !== undefined) values.credits = patch.credits;
  if (patch.priceCents !== undefined) values.priceCents = patch.priceCents;
  if (patch.description !== undefined) values.description = patch.description;
  if (patch.status !== undefined) values.status = patch.status;
  if (patch.sortOrder !== undefined) values.sortOrder = patch.sortOrder;
  if (!Object.keys(values).length) throw new UserError("没有需要更新的字段", 400);

  const db = await getDb();
  try {
    const [row] = await db
      .update(creditPackages)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(creditPackages.code, code))
      .returning();
    if (!row) throw new UserError("套餐不存在", 404);
    return toPackage(row);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new UserError("套餐编码已存在", 409);
    throw e;
  }
}

// ---------------- 订单 ----------------

export type Order = {
  id: string;
  orderNo: string;
  userId: string;
  packageId: string;
  packageCode: string;
  packageName: string;
  credits: number;
  priceCents: number;
  priceLabel: string;
  status: OrderStatus;
  paymentMethod: string;
  paymentRef: string;
  createdAt: string;
  paidAt: string | null;
};

/** db.execute 走原生 SQL，列名是 snake_case，单独一条映射 */
type OrderRaw = {
  id: string;
  order_no: string;
  user_id: string;
  package_id: string;
  package_code: string;
  package_name: string;
  credits: number;
  price_cents: number;
  status: OrderStatus;
  payment_method: string;
  payment_ref: string;
  created_at: Date;
  paid_at: Date | null;
};

function toOrder(row: CreditOrderRow): Order {
  return {
    id: row.id,
    orderNo: row.orderNo,
    userId: row.userId,
    packageId: row.packageId,
    packageCode: row.packageCode,
    packageName: row.packageName,
    credits: row.credits,
    priceCents: row.priceCents,
    priceLabel: yuan(row.priceCents),
    status: row.status as OrderStatus,
    paymentMethod: row.paymentMethod,
    paymentRef: row.paymentRef,
    createdAt: iso(row.createdAt)!,
    paidAt: iso(row.paidAt),
  };
}

function toOrderRaw(row: OrderRaw): Order {
  return {
    id: row.id,
    orderNo: row.order_no,
    userId: row.user_id,
    packageId: row.package_id,
    packageCode: row.package_code,
    packageName: row.package_name,
    credits: row.credits,
    priceCents: row.price_cents,
    priceLabel: yuan(row.price_cents),
    status: row.status,
    paymentMethod: row.payment_method,
    paymentRef: row.payment_ref,
    createdAt: iso(row.created_at)!,
    paidAt: iso(row.paid_at),
  };
}

function orderNo(): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `MT${stamp}${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
}

export async function createOrder(userId: string, packageCode: string): Promise<Order> {
  await ensureCreditsSchema();
  const pkg = await findPackage(packageCode);
  if (!pkg || pkg.status !== "active") throw new UserError("套餐不存在或已下架", 404);
  const db = await getDb();
  const [row] = await db
    .insert(creditOrders)
    .values({
      id: randomUUID(),
      orderNo: orderNo(),
      userId,
      packageId: pkg.id,
      packageCode: pkg.code,
      packageName: pkg.name,
      credits: pkg.credits,
      priceCents: pkg.priceCents,
    })
    .returning();
  return toOrder(row);
}

export async function findOrder(id: string): Promise<Order | null> {
  await ensureCreditsSchema();
  const db = await getDb();
  const [row] = await db.select().from(creditOrders).where(eq(creditOrders.id, id));
  return row ? toOrder(row) : null;
}

/** 支付回调只带商户订单号（out_trade_no），按订单号反查 */
export async function findOrderByNo(orderNo: string): Promise<Order | null> {
  await ensureCreditsSchema();
  const db = await getDb();
  const [row] = await db.select().from(creditOrders).where(eq(creditOrders.orderNo, orderNo));
  return row ? toOrder(row) : null;
}

export async function listOrders(opts: { userId?: string; limit: number; offset: number }): Promise<{ items: Order[]; total: number }> {
  await ensureCreditsSchema();
  const db = await getDb();
  const where = opts.userId ? eq(creditOrders.userId, opts.userId) : undefined;
  const [rows, [count]] = await Promise.all([
    db
      .select()
      .from(creditOrders)
      .where(where)
      .orderBy(desc(creditOrders.createdAt))
      .limit(opts.limit)
      .offset(opts.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(creditOrders).where(where),
  ]);
  return { items: rows.map(toOrder), total: count?.n ?? 0 };
}

/** 确认支付：订单置为 paid 与积分入账在同一条 SQL 里完成，重复调用安全 */
export async function payOrder(id: string, payment: { method?: string; ref?: string } = {}): Promise<Order> {
  await ensureCreditsSchema();
  const db = await getDb();
  const { rows } = await db.execute(sql`
    with claim as (
      update credit_orders set status = 'paid', paid_at = now(),
             payment_method = ${payment.method ?? "模拟支付"}, payment_ref = ${payment.ref ?? `PAY-${id.slice(0, 8)}`}
      where id = ${id} and status = 'pending' returning *
    ),
    upd as (
      update credit_accounts a set balance = a.balance + c.credits, updated_at = now()
      from claim c where a.user_id = c.user_id returning a.user_id, a.balance
    ),
    log as (
      insert into credit_ledger (user_id, delta, reason, balance_after, order_id, ref)
      select user_id, (select credits from claim), '购买积分', balance, ${id}, ${payment.ref ?? `PAY-${id.slice(0, 8)}`} from upd returning id
    )
    select * from claim
  `);
  const row = rows[0] as unknown as OrderRaw | undefined;
  if (!row) {
    const [existing] = await db.select().from(creditOrders).where(eq(creditOrders.id, id));
    if (!existing) throw new UserError("订单不存在", 404);
    throw new UserError(`订单状态为 ${existing.status}，无法重复支付`, 409);
  }
  return toOrderRaw(row);
}

export async function cancelOrder(id: string): Promise<Order> {
  await ensureCreditsSchema();
  const db = await getDb();
  const [row] = await db
    .update(creditOrders)
    .set({ status: "cancelled" })
    .where(and(eq(creditOrders.id, id), eq(creditOrders.status, "pending")))
    .returning();
  if (!row) throw new UserError("订单不存在或已处理", 409);
  return toOrder(row);
}

// ---------------- 管理视图 ----------------

export async function listAccounts(opts: { limit: number; offset: number }): Promise<{ items: Array<Account & { username: string; email: string; displayName: string }>; total: number }> {
  await ensureCreditsSchema();
  const db = await getDb();
  const [rows, [count]] = await Promise.all([
    db
      .select({
        account: creditAccounts,
        username: appUsers.username,
        email: appUsers.email,
        displayName: appUsers.displayName,
      })
      .from(creditAccounts)
      .innerJoin(appUsers, eq(appUsers.id, creditAccounts.userId))
      .orderBy(desc(creditAccounts.balance))
      .limit(opts.limit)
      .offset(opts.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(creditAccounts),
  ]);
  return {
    items: rows.map((r) => ({
      ...toAccount(r.account),
      username: r.username,
      email: r.email,
      displayName: r.displayName,
    })),
    total: count?.n ?? 0,
  };
}

export async function walletStats(): Promise<{ accounts: number; totalBalance: number; paidOrders: number; pendingOrders: number; revenueCents: number }> {
  await ensureCreditsSchema();
  const db = await getDb();
  const { rows } = await db.execute(sql`
    select (select count(*)::int from credit_accounts) as accounts,
           (select coalesce(sum(balance),0)::int from credit_accounts) as total_balance,
           (select count(*)::int from credit_orders where status = 'paid') as paid_orders,
           (select count(*)::int from credit_orders where status = 'pending') as pending_orders,
           (select coalesce(sum(price_cents),0)::int from credit_orders where status = 'paid') as revenue_cents
  `);
  const row = rows[0] as
    | { accounts: number; total_balance: number; paid_orders: number; pending_orders: number; revenue_cents: number }
    | undefined;
  return {
    accounts: row?.accounts ?? 0,
    totalBalance: row?.total_balance ?? 0,
    paidOrders: row?.paid_orders ?? 0,
    pendingOrders: row?.pending_orders ?? 0,
    revenueCents: row?.revenue_cents ?? 0,
  };
}
