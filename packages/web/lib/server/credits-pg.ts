/**
 * PostgreSQL 积分钱包：账户 / 流水 / 积分包 / 订单。
 *
 * 与 QQ 那套 studio/accounts.json 的本地积分并存：
 *   - 账号密码登录（mf_session）走这里的 PG 积分
 *   - QQ 登录（mf_qq_session）仍走 CreditsStore
 * 余额更新全部用单条 SQL 的 CTE 原子完成，避免并发扣成负数。
 */
import { randomUUID } from "node:crypto";
import { userPool, UserError } from "./users";

export type PackageStatus = "active" | "off";
export type OrderStatus = "pending" | "paid" | "cancelled" | "refunded";

/** 新账号注册赠送积分 */
export const INITIAL_CREDITS = 100;

const SCHEMA = `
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
  id            uuid PRIMARY KEY,
  order_no      varchar(32) NOT NULL UNIQUE,
  user_id       uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  package_id    uuid NOT NULL REFERENCES credit_packages(id),
  package_code  varchar(32) NOT NULL,
  package_name  varchar(64) NOT NULL,
  credits       integer NOT NULL CHECK (credits > 0),
  price_cents   integer NOT NULL CHECK (price_cents >= 0),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','refunded')),
  payment_method text NOT NULL DEFAULT '',
  payment_ref    text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  paid_at       timestamptz
);
CREATE INDEX IF NOT EXISTS idx_credit_orders_user ON credit_orders(user_id, created_at DESC);
`;

const SEED_PACKAGES = [
  { code: "trial", name: "体验包", credits: 100, priceCents: 990, description: "试水创作，约 50 次生成", sortOrder: 10 },
  { code: "standard", name: "标准包", credits: 500, priceCents: 3900, description: "常用之选，约 250 次生成", sortOrder: 20 },
  { code: "value", name: "超值包", credits: 1200, priceCents: 7900, description: "多送 200，约 600 次生成", sortOrder: 30 },
  { code: "pro", name: "专业包", credits: 3000, priceCents: 16900, description: "批量创作，约 1500 次生成", sortOrder: 40 },
];

let ready: Promise<void> | undefined;

export async function ensureCreditsSchema(): Promise<void> {
  return (ready ??= (async () => {
    const pool = await userPool();
    await pool.query(SCHEMA);
    for (const p of SEED_PACKAGES) {
      await pool.query(
        `INSERT INTO credit_packages (id, code, name, credits, price_cents, description, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING`,
        [randomUUID(), p.code, p.name, p.credits, p.priceCents, p.description, p.sortOrder],
      );
    }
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

export async function accountOf(userId: string): Promise<Account | null> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<{ user_id: string; balance: number; created_at: Date; updated_at: Date }>(
    "SELECT * FROM credit_accounts WHERE user_id = $1",
    [userId],
  );
  const row = r.rows[0];
  return row
    ? { userId: row.user_id, balance: row.balance, createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)! }
    : null;
}

/** 首次访问时开户并入账赠送积分；已开户则原样返回 */
export async function ensureAccount(userId: string): Promise<Account> {
  await ensureCreditsSchema();
  const pool = await userPool();
  await pool.query(
    `WITH ins AS (
       INSERT INTO credit_accounts (user_id, balance) VALUES ($1, $2)
       ON CONFLICT (user_id) DO NOTHING RETURNING user_id
     )
     INSERT INTO credit_ledger (user_id, delta, reason, balance_after)
     SELECT user_id, $2, '注册赠送', $2 FROM ins`,
    [userId, INITIAL_CREDITS],
  );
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

type LedgerRow = {
  id: string;
  user_id: string;
  delta: number;
  reason: string;
  balance_after: number;
  ref: string | null;
  order_id: string | null;
  actor_id: string | null;
  created_at: Date;
};

function toLedger(row: LedgerRow): LedgerItem {
  return {
    id: String(row.id),
    userId: row.user_id,
    delta: row.delta,
    reason: row.reason,
    balanceAfter: row.balance_after,
    ref: row.ref,
    orderId: row.order_id,
    actorId: row.actor_id,
    createdAt: iso(row.created_at)!,
  };
}

export async function listLedger(opts: { userId?: string; limit: number; offset: number }): Promise<{ items: LedgerItem[]; total: number }> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const args: unknown[] = [];
  let where = "";
  if (opts.userId) {
    args.push(opts.userId);
    where = "WHERE user_id = $1";
  }
  const [rows, count] = await Promise.all([
    pool.query<LedgerRow>(`SELECT * FROM credit_ledger ${where} ORDER BY created_at DESC, id DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [
      ...args,
      opts.limit,
      opts.offset,
    ]),
    pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM credit_ledger ${where}`, args),
  ]);
  return { items: rows.rows.map(toLedger), total: count.rows[0]?.n ?? 0 };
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
  const pool = await userPool();
  const r = await pool.query<{ balance: number }>(
    `WITH upd AS (
       UPDATE credit_accounts SET balance = balance + $1, updated_at = now()
       WHERE user_id = $2 AND balance + $1 >= 0
       RETURNING user_id, balance
     )
     INSERT INTO credit_ledger (user_id, delta, reason, balance_after, ref, actor_id, order_id)
     SELECT user_id, $1, $3, balance, $4, $5, $6 FROM upd
     RETURNING balance_after AS balance`,
    [opts.delta, opts.userId, opts.reason, opts.ref ?? null, opts.actorId ?? null, opts.orderId ?? null],
  );
  const row = r.rows[0];
  if (!row) return null; // 余额不足或账户不存在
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

type PackageRow = {
  id: string;
  code: string;
  name: string;
  credits: number;
  price_cents: number;
  description: string;
  status: PackageStatus;
  sort_order: number;
  created_at: Date;
  updated_at: Date;
};

function toPackage(row: PackageRow): CreditPackage {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    credits: row.credits,
    priceCents: row.price_cents,
    priceLabel: yuan(row.price_cents),
    description: row.description,
    status: row.status,
    sortOrder: row.sort_order,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
  };
}

export async function listPackages(onlyActive: boolean): Promise<CreditPackage[]> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<PackageRow>(
    `SELECT * FROM credit_packages ${onlyActive ? "WHERE status = 'active'" : ""} ORDER BY sort_order, created_at`,
  );
  return r.rows.map(toPackage);
}

export async function findPackage(code: string): Promise<CreditPackage | null> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<PackageRow>("SELECT * FROM credit_packages WHERE code = $1", [code]);
  return r.rows[0] ? toPackage(r.rows[0]) : null;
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
  const pool = await userPool();
  try {
    const r = await pool.query<PackageRow>(
      `INSERT INTO credit_packages (id, code, name, credits, price_cents, description, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [randomUUID(), input.code, input.name, input.credits, input.priceCents, input.description ?? "", input.status ?? "active", input.sortOrder ?? 0],
    );
    return toPackage(r.rows[0]);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new UserError("套餐编码已存在", 409);
    throw e;
  }
}

export async function updatePackage(code: string, patch: ReturnType<typeof normalizePackage>): Promise<CreditPackage> {
  await ensureCreditsSchema();
  const sets: string[] = [];
  const args: unknown[] = [];
  const add = (col: string, v: unknown) => {
    args.push(v);
    sets.push(`${col} = $${args.length}`);
  };
  if (patch.code !== undefined) add("code", patch.code);
  if (patch.name !== undefined) add("name", patch.name);
  if (patch.credits !== undefined) add("credits", patch.credits);
  if (patch.priceCents !== undefined) add("price_cents", patch.priceCents);
  if (patch.description !== undefined) add("description", patch.description);
  if (patch.status !== undefined) add("status", patch.status);
  if (patch.sortOrder !== undefined) add("sort_order", patch.sortOrder);
  if (!sets.length) throw new UserError("没有需要更新的字段", 400);
  args.push(code);
  const pool = await userPool();
  try {
    const r = await pool.query<PackageRow>(
      `UPDATE credit_packages SET ${sets.join(", ")}, updated_at = now() WHERE code = $${args.length} RETURNING *`,
      args,
    );
    if (!r.rows[0]) throw new UserError("套餐不存在", 404);
    return toPackage(r.rows[0]);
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

type OrderRow = {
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

function toOrder(row: OrderRow): Order {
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
  return `MF${stamp}${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
}

export async function createOrder(userId: string, packageCode: string): Promise<Order> {
  await ensureCreditsSchema();
  const pkg = await findPackage(packageCode);
  if (!pkg || pkg.status !== "active") throw new UserError("套餐不存在或已下架", 404);
  const pool = await userPool();
  const r = await pool.query<OrderRow>(
    `INSERT INTO credit_orders (id, order_no, user_id, package_id, package_code, package_name, credits, price_cents)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [randomUUID(), orderNo(), userId, pkg.id, pkg.code, pkg.name, pkg.credits, pkg.priceCents],
  );
  return toOrder(r.rows[0]);
}

export async function findOrder(id: string): Promise<Order | null> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<OrderRow>("SELECT * FROM credit_orders WHERE id = $1", [id]);
  return r.rows[0] ? toOrder(r.rows[0]) : null;
}

/** 支付回调只带商户订单号（out_trade_no），按订单号反查 */
export async function findOrderByNo(orderNo: string): Promise<Order | null> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<OrderRow>("SELECT * FROM credit_orders WHERE order_no = $1", [orderNo]);
  return r.rows[0] ? toOrder(r.rows[0]) : null;
}

export async function listOrders(opts: { userId?: string; limit: number; offset: number }): Promise<{ items: Order[]; total: number }> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const args: unknown[] = [];
  let where = "";
  if (opts.userId) {
    args.push(opts.userId);
    where = "WHERE user_id = $1";
  }
  const [rows, count] = await Promise.all([
    pool.query<OrderRow>(`SELECT * FROM credit_orders ${where} ORDER BY created_at DESC LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [
      ...args,
      opts.limit,
      opts.offset,
    ]),
    pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM credit_orders ${where}`, args),
  ]);
  return { items: rows.rows.map(toOrder), total: count.rows[0]?.n ?? 0 };
}

/** 确认支付：订单置为 paid 与积分入账在同一条 SQL 里完成，重复调用安全 */
export async function payOrder(id: string, payment: { method?: string; ref?: string } = {}): Promise<Order> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<OrderRow>(
    `WITH claim AS (
       UPDATE credit_orders SET status = 'paid', paid_at = now(),
              payment_method = $2, payment_ref = $3
       WHERE id = $1 AND status = 'pending' RETURNING *
     ),
     upd AS (
       UPDATE credit_accounts a SET balance = a.balance + c.credits, updated_at = now()
       FROM claim c WHERE a.user_id = c.user_id RETURNING a.user_id, a.balance
     ),
     log AS (
       INSERT INTO credit_ledger (user_id, delta, reason, balance_after, order_id, ref)
       SELECT user_id, (SELECT credits FROM claim), '购买积分', balance, $1, $3 FROM upd RETURNING id
     )
     SELECT * FROM claim`,
    [id, payment.method ?? "模拟支付", payment.ref ?? `PAY-${id.slice(0, 8)}`],
  );
  if (!r.rows[0]) {
    const existing = await pool.query<OrderRow>("SELECT * FROM credit_orders WHERE id = $1", [id]);
    if (!existing.rows[0]) throw new UserError("订单不存在", 404);
    throw new UserError(`订单状态为 ${existing.rows[0].status}，无法重复支付`, 409);
  }
  return toOrder(r.rows[0]);
}

export async function cancelOrder(id: string): Promise<Order> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<OrderRow>(
    "UPDATE credit_orders SET status = 'cancelled' WHERE id = $1 AND status = 'pending' RETURNING *",
    [id],
  );
  if (!r.rows[0]) throw new UserError("订单不存在或已处理", 409);
  return toOrder(r.rows[0]);
}

// ---------------- 管理视图 ----------------

export async function listAccounts(opts: { limit: number; offset: number }): Promise<{ items: Array<Account & { username: string; email: string; displayName: string }>; total: number }> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const [rows, count] = await Promise.all([
    pool.query<{ user_id: string; balance: number; created_at: Date; updated_at: Date; username: string; email: string; display_name: string }>(
      `SELECT a.*, u.username, u.email, u.display_name FROM credit_accounts a
       JOIN app_users u ON u.id = a.user_id ORDER BY a.balance DESC LIMIT $1 OFFSET $2`,
      [opts.limit, opts.offset],
    ),
    pool.query<{ n: number }>("SELECT count(*)::int AS n FROM credit_accounts"),
  ]);
  return {
    items: rows.rows.map((r) => ({
      userId: r.user_id,
      balance: r.balance,
      createdAt: iso(r.created_at)!,
      updatedAt: iso(r.updated_at)!,
      username: r.username,
      email: r.email,
      displayName: r.display_name,
    })),
    total: count.rows[0]?.n ?? 0,
  };
}

export async function walletStats(): Promise<{ accounts: number; totalBalance: number; paidOrders: number; pendingOrders: number; revenueCents: number }> {
  await ensureCreditsSchema();
  const pool = await userPool();
  const r = await pool.query<{ accounts: number; total_balance: number; paid_orders: number; pending_orders: number; revenue_cents: number }>(
    `SELECT (SELECT count(*)::int FROM credit_accounts) AS accounts,
            (SELECT coalesce(sum(balance),0)::int FROM credit_accounts) AS total_balance,
            (SELECT count(*)::int FROM credit_orders WHERE status='paid') AS paid_orders,
            (SELECT count(*)::int FROM credit_orders WHERE status='pending') AS pending_orders,
            (SELECT coalesce(sum(price_cents),0)::int FROM credit_orders WHERE status='paid') AS revenue_cents`,
  );
  const row = r.rows[0];
  return {
    accounts: row?.accounts ?? 0,
    totalBalance: row?.total_balance ?? 0,
    paidOrders: row?.paid_orders ?? 0,
    pendingOrders: row?.pending_orders ?? 0,
    revenueCents: row?.revenue_cents ?? 0,
  };
}
