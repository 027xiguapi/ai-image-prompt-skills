/**
 * 积分钱包 HTTP 层：用户查余额/流水/下单/确认支付，管理员赠分与套餐订单管理。
 * 路由统一前缀 /wallet，由 handleApi 分发；鉴权复用账号密码用户的 mf_session。
 */
import {
  UserError,
  sessionUser,
  type PublicUser,
} from "./users";
import {
  INITIAL_CREDITS,
  accountOf,
  adjustCredits,
  cancelOrder,
  createOrder,
  createPackage,
  ensureAccount,
  ensureCreditsSchema,
  findOrder,
  findOrderByNo,
  findPackage,
  listAccounts,
  listLedger,
  listOrders,
  listPackages,
  normalizePackage,
  payOrder,
  updatePackage,
  walletStats,
  type CreditPackage,
  type Order,
} from "./credits-pg";
import {
  epayAck,
  epayCreatePayment,
  epayFail,
  epayVerify,
  notifyParams,
  payConfig,
  payStatus,
} from "./payment";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
};

function json(status: number, body: unknown, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache", ...CORS, ...extra },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  if (text.length > 1024 * 1024) throw new UserError("请求体超过 1MB", 413);
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new UserError("请求体不是合法 JSON", 400);
  }
}

function dbError(e: unknown): Response {
  if (e instanceof UserError) return json(e.status, { error: e.message });
  const code = (e as { code?: string }).code;
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "28P01" || code === "3D000" || code === "42P01" || code === "ETIMEDOUT") {
    return json(503, { error: "数据库不可用，请检查 PostgreSQL 服务与 DATABASE_URL 配置" });
  }
  return json(500, { error: `积分服务错误：${(e as Error).message ?? e}` });
}

const num = (v: string | null, fallback: number, min: number, max: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), min), max) : fallback;
};

async function requireUser(request: Request): Promise<PublicUser> {
  const user = await sessionUser(request);
  if (!user) throw new UserError("请先登录账号", 401);
  return user;
}

async function requireAdmin(request: Request): Promise<PublicUser> {
  const user = await requireUser(request);
  if (user.role !== "admin") throw new UserError("需要管理员权限", 403);
  return user;
}

/** 返回 undefined 表示这条路由不属于钱包系统 */
export async function handleWalletApi(request: Request, pathname: string, method: string): Promise<Response | undefined> {
  if (!/^\/wallet(\/|$)/.test(pathname)) return undefined;
  const url = new URL(request.url);

  // 支付网关直连的回调，没有登录态，先于鉴权分支处理
  if (pathname === "/wallet/epay/notify") return handleEpayNotify(request, url, method);
  if (pathname === "/wallet/epay/return") return handleEpayReturn(url);

  try {
    await ensureCreditsSchema();

    // ---------- 公开：积分包目录 ----------
    if (method === "GET" && pathname === "/wallet/packages") {
      return json(200, {
        packages: await listPackages(true),
        initialCredits: INITIAL_CREDITS,
        payment: payStatus(url.origin),
      });
    }

    // ---------- 登录用户 ----------
    if (pathname === "/wallet/me" && method === "GET") {
      const user = await requireUser(request);
      const account = await ensureAccount(user.id);
      const [ledger, orders] = await Promise.all([
        listLedger({ userId: user.id, limit: 20, offset: 0 }),
        listOrders({ userId: user.id, limit: 10, offset: 0 }),
      ]);
      return json(200, {
        account,
        ledger,
        orders,
        packages: await listPackages(true),
        payment: payStatus(url.origin),
      });
    }

    if (pathname === "/wallet/ledger" && method === "GET") {
      const user = await requireUser(request);
      return json(200, await listLedger({ userId: user.id, limit: num(url.searchParams.get("limit"), 20, 1, 100), offset: num(url.searchParams.get("offset"), 0, 0, 1_000_000) }));
    }

    if (pathname === "/wallet/orders" && method === "GET") {
      const user = await requireUser(request);
      return json(200, await listOrders({ userId: user.id, limit: num(url.searchParams.get("limit"), 20, 1, 100), offset: num(url.searchParams.get("offset"), 0, 0, 1_000_000) }));
    }

    if (pathname === "/wallet/orders" && method === "POST") {
      const user = await requireUser(request);
      const body = await readJson(request);
      const code = String(body.packageCode ?? body.code ?? "").trim();
      if (!code) throw new UserError("请选择积分套餐", 400);
      const order = await createOrder(user.id, code);
      return json(201, { order, note: "订单已创建，确认支付后积分自动到账" });
    }

    // 单笔订单查询：前端支付页轮询到账状态
    const orderRead = pathname.match(/^\/wallet\/orders\/([^/]+)$/);
    if (orderRead && method === "GET") {
      const user = await requireUser(request);
      const target = await findOrder(decodeURIComponent(orderRead[1]));
      if (!target || target.userId !== user.id) throw new UserError("订单不存在", 404);
      return json(200, { order: target, account: await accountOf(user.id) });
    }

    const orderMatch = pathname.match(/^\/wallet\/orders\/([^/]+)\/(pay|cancel)$/);
    if (orderMatch) {
      const user = await requireUser(request);
      const id = decodeURIComponent(orderMatch[1]);
      // 只允许操作自己的订单（管理员也不能代付别人的订单）
      const target = await findOrder(id);
      if (!target || target.userId !== user.id) throw new UserError("订单不存在", 404);
      if (orderMatch[2] === "pay") {
        return await beginPayment(request, url, user, target);
      }
      return json(200, { order: await cancelOrder(id) });
    }

    // ---------- 管理员 ----------
    if (pathname.startsWith("/wallet/admin/")) {
      const admin = await requireAdmin(request);
      const tail = pathname.slice("/wallet/admin/".length);

      if (tail === "stats" && method === "GET") {
        return json(200, await walletStats());
      }

      if (tail === "accounts" && method === "GET") {
        return json(200, await listAccounts({ limit: num(url.searchParams.get("limit"), 20, 1, 100), offset: num(url.searchParams.get("offset"), 0, 0, 1_000_000) }));
      }

      if (tail === "grant" && method === "POST") {
        const body = await readJson(request);
        const userId = String(body.userId ?? "").trim();
        const amount = Number(body.amount);
        const reason = String(body.reason ?? "管理员调整").trim();
        if (!userId) throw new UserError("请指定用户", 400);
        if (!Number.isInteger(amount) || amount === 0) throw new UserError("积分变动必须是非零整数", 400);
        if (reason.length > 200) throw new UserError("原因不能超过 200 字", 400);
        const account = await adjustCredits({ userId, delta: amount, reason, actorId: admin.id });
        if (!account) throw new UserError("用户不存在，或扣减后余额不足", 400);
        return json(200, { account });
      }

      if (tail === "ledger" && method === "GET") {
        const userId = url.searchParams.get("userId") ?? undefined;
        return json(200, await listLedger({ userId, limit: num(url.searchParams.get("limit"), 20, 1, 100), offset: num(url.searchParams.get("offset"), 0, 0, 1_000_000) }));
      }

      if (tail === "orders" && method === "GET") {
        const userId = url.searchParams.get("userId") ?? undefined;
        return json(200, await listOrders({ userId, limit: num(url.searchParams.get("limit"), 20, 1, 100), offset: num(url.searchParams.get("offset"), 0, 0, 1_000_000) }));
      }

      if (tail === "packages" && method === "GET") {
        return json(200, { packages: await listPackages(false) });
      }

      if (tail === "packages" && method === "POST") {
        const input = normalizePackage(await readJson(request)) as Partial<CreditPackage>;
        const created = await createPackage(input);
        return json(201, { package: created });
      }

      const pkgMatch = tail.match(/^packages\/([^/]+)$/);
      if (pkgMatch && method === "PATCH") {
        const code = decodeURIComponent(pkgMatch[1]);
        const patch = normalizePackage(await readJson(request), true);
        return json(200, { package: await updatePackage(code, patch) });
      }

      const adminOrderMatch = tail.match(/^orders\/([^/]+)\/(pay|cancel)$/);
      if (adminOrderMatch) {
        const id = decodeURIComponent(adminOrderMatch[1]);
        if (adminOrderMatch[2] === "pay") {
          const body = await readJson(request);
          return json(200, { order: await payOrder(id, { method: String(body.method ?? "管理员确认"), ref: String(body.ref ?? `ADMIN-${id.slice(0, 8)}`) }) });
        }
        return json(200, { order: await cancelOrder(id) });
      }
    }

    return json(404, { error: `未知路由 ${method} ${pathname}` });
  } catch (e) {
    return dbError(e);
  }
}

/**
 * 发起支付：配了易支付就返回收银台地址，等异步通知到账；
 * 没配就沿用模拟支付直接入账（仅限开发环境，前端会明确标注）。
 */
async function beginPayment(request: Request, url: URL, user: PublicUser, order: Order): Promise<Response> {
  const body = await readJson(request);
  if (order.status === "paid") throw new UserError("订单已支付，无需重复支付", 409);
  if (order.status !== "pending") throw new UserError(`订单状态为 ${order.status}，无法支付`, 409);

  const cfg = payConfig();
  if (!cfg) {
    const paid = await payOrder(order.id, {
      method: String(body.method ?? "模拟支付"),
      ref: String(body.ref ?? `PAY-${order.id.slice(0, 8)}`),
    });
    return json(200, {
      mode: "mock",
      order: paid,
      account: await accountOf(user.id),
      note: "未配置支付渠道，本次为模拟支付，积分已直接到账",
    });
  }

  const channel = String(body.channel ?? "alipay");
  if (!cfg.channels.some((c) => c.type === channel)) throw new UserError("不支持的支付渠道", 400);

  const payment = await epayCreatePayment({
    orderNo: order.orderNo,
    money: (order.priceCents / 100).toFixed(2),
    name: `${order.packageName}（${order.credits} 积分）`,
    channel,
    origin: url.origin,
  });
  return json(200, {
    mode: "epay",
    order,
    payment,
    note: "请扫码或在收银台完成支付，到账后积分自动入账",
  });
}

/** 易支付异步通知：验签 → 校验商户与金额 → 幂等入账 */
async function handleEpayNotify(request: Request, url: URL, method: string): Promise<Response> {
  if (method !== "GET" && method !== "POST") return epayFail("不支持的请求方法");
  const cfg = payConfig();
  if (!cfg) return epayFail("未配置支付渠道");

  let params: Record<string, string>;
  try {
    if (method === "POST") {
      const fd = await request.formData();
      params = {};
      for (const [k, v] of fd.entries()) params[k] = String(v);
    } else {
      params = notifyParams(url);
    }
  } catch {
    return epayFail("参数解析失败");
  }

  if (!epayVerify(params, cfg.key)) return epayFail("签名校验失败");
  if (params.pid && params.pid !== cfg.pid) return epayFail("商户号不匹配");

  const tradeStatus = params.trade_status ?? "";
  if (tradeStatus !== "TRADE_SUCCESS" && tradeStatus !== "TRADE_FINISHED") {
    return epayFail(`交易状态 ${tradeStatus || "空"}`);
  }
  const orderNo = params.out_trade_no ?? "";
  if (!orderNo) return epayFail("缺少订单号");

  try {
    const order = await findOrderByNo(orderNo);
    if (!order) return epayFail("订单不存在");

    // 先校验金额再看状态：即使订单已支付，金额不符也要明确报错
    const paidCents = Math.round(Number(params.money ?? NaN) * 100);
    if (!Number.isFinite(paidCents) || paidCents !== order.priceCents) {
      return epayFail("金额与订单不一致");
    }

    if (order.status === "paid") return epayAck(); // 网关重复通知，直接成功应答
    if (order.status !== "pending") return epayFail(`订单状态 ${order.status}`);

    await payOrder(order.id, {
      method: `易支付·${params.type || "在线支付"}`,
      ref: params.trade_no || `EPA-${order.orderNo}`,
    });
    return epayAck();
  } catch (e) {
    // 并发通知下 payOrder 可能报「已支付」，按幂等处理
    if (e instanceof UserError && e.status === 409) return epayAck();
    return epayFail((e as Error).message);
  }
}

/** 支付完成后浏览器回跳：验签后回到钱包页，页面轮询订单状态 */
function handleEpayReturn(url: URL): Response {
  const cfg = payConfig();
  const params = notifyParams(url);
  const target = new URL("/wallet", url);
  const orderNo = params.out_trade_no ?? "";

  if (cfg && params.sign && !epayVerify(params, cfg.key)) target.searchParams.set("pay", "verify-failed");
  else if (params.trade_status === "TRADE_SUCCESS") target.searchParams.set("pay", "return");
  else target.searchParams.set("pay", params.trade_status || "return");
  if (orderNo) target.searchParams.set("orderNo", orderNo);

  return new Response(null, { status: 302, headers: { location: `${target.pathname}${target.search}` } });
}
