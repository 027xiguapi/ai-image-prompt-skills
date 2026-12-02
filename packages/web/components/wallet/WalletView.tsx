"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

type Account = { userId: string; balance: number; createdAt: string; updatedAt: string };
type LedgerItem = { id: string; userId: string; delta: number; reason: string; balanceAfter: number; ref: string | null; orderId: string | null; createdAt: string };
type Order = {
  id: string; orderNo: string; userId: string; packageCode: string; packageName: string; credits: number;
  priceCents: number; priceLabel: string; status: string; paymentMethod: string; createdAt: string; paidAt: string | null;
};
type Package = {
  id: string; code: string; name: string; credits: number; priceCents: number; priceLabel: string;
  description: string; status: string; sortOrder: number;
};
type Me = { id: string; username: string; displayName: string; role: "admin" | "user" };
type PayChannel = { type: string; label: string };
type PaymentStatus = { configured: boolean; channels: PayChannel[]; hint: string };
type PayFlow = { order: Order; payUrl: string; qrCode?: string; channel: string };

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("zh-CN", { hour12: false }) : "—");
const statusText: Record<string, string> = { pending: "待支付", paid: "已支付", cancelled: "已取消", refunded: "已退款" };

export function WalletView() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [account, setAccount] = useState<Account | null>(null);
  const [ledger, setLedger] = useState<LedgerItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [packages, setPackages] = useState<Package[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pay, setPay] = useState<PaymentStatus>({ configured: false, channels: [], hint: "" });
  const [payFlow, setPayFlow] = useState<PayFlow | null>(null);

  // 管理面板
  const [stats, setStats] = useState<{ accounts: number; totalBalance: number; paidOrders: number; pendingOrders: number; revenueCents: number } | null>(null);
  const [adminAccounts, setAdminAccounts] = useState<Array<Account & { username: string; email: string; displayName: string }>>([]);
  const [adminLedger, setAdminLedger] = useState<LedgerItem[]>([]);
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [adminPackages, setAdminPackages] = useState<Package[]>([]);
  const [grantUser, setGrantUser] = useState("");
  const [grantAmount, setGrantAmount] = useState("100");
  const [grantReason, setGrantReason] = useState("管理员赠分");
  const [newPkg, setNewPkg] = useState({ code: "", name: "", credits: "500", priceCents: "3900", description: "", sortOrder: "50" });

  const load = useCallback(async () => {
    try {
      const meRes = await api<{ user: Me | null }>("/auth/me");
      if (!meRes.user) { setMe(null); return; }
      setMe(meRes.user);
      const wallet = await api<{ account: Account; ledger: { items: LedgerItem[] }; orders: { items: Order[] }; packages: Package[]; payment: PaymentStatus }>("/wallet/me");
      setAccount(wallet.account);
      setLedger(wallet.ledger.items);
      setOrders(wallet.orders.items);
      setPackages(wallet.packages);
      if (wallet.payment) setPay(wallet.payment);
      if (meRes.user.role === "admin") await loadAdmin();
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const loadAdmin = useCallback(async () => {
    try {
      const [s, a, l, o, p] = await Promise.all([
        api<{ accounts: number; totalBalance: number; paidOrders: number; pendingOrders: number; revenueCents: number }>("/wallet/admin/stats"),
        api<{ items: Array<Account & { username: string; email: string; displayName: string }> }>("/wallet/admin/accounts?limit=50"),
        api<{ items: LedgerItem[] }>("/wallet/admin/ledger?limit=30"),
        api<{ items: Order[] }>("/wallet/admin/orders?limit=30"),
        api<{ packages: Package[] }>("/wallet/admin/packages"),
      ]);
      setStats(s); setAdminAccounts(a.items); setAdminLedger(l.items); setAdminOrders(o.items); setAdminPackages(p.packages);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function buy(pkg: Package, channel = "alipay") {
    setBusy(pkg.code); setError(""); setNotice(""); setPayFlow(null);
    try {
      const { order } = await api<{ order: Order }>("/wallet/orders", { method: "POST", body: JSON.stringify({ packageCode: pkg.code }) });
      const res = await api<{
        mode: "mock" | "epay";
        order: Order;
        account?: Account;
        payment?: { payUrl: string; qrCode?: string };
        note?: string;
      }>(`/wallet/orders/${order.id}/pay`, { method: "POST", body: JSON.stringify({ channel }) });

      if (res.mode === "mock") {
        if (res.account) setAccount(res.account);
        setNotice(`已兑换 ${pkg.name}：+${pkg.credits} 积分（模拟支付，订单 ${order.orderNo}）`);
        window.dispatchEvent(new Event("mf:credits-changed"));
        await load();
      } else if (res.payment) {
        setPayFlow({ order: res.order, payUrl: res.payment.payUrl, qrCode: res.payment.qrCode, channel });
        setNotice(`订单 ${order.orderNo} 已创建，请在收银台完成支付`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(""); }
  }

  // 支付进行中：轮询订单状态，到账后刷新余额并关闭收银台
  useEffect(() => {
    if (!payFlow) return;
    const orderId = payFlow.order.id;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const r = await api<{ order: Order; account: Account }>(`/wallet/orders/${orderId}`);
        if (stopped) return;
        if (r.order.status === "paid") {
          setAccount(r.account);
          setNotice(`支付成功：+${r.order.credits} 积分已到账（订单 ${r.order.orderNo}）`);
          setPayFlow(null);
          window.dispatchEvent(new Event("mf:credits-changed"));
          await load();
        } else if (r.order.status === "cancelled") {
          setError("订单已取消");
          setPayFlow(null);
        }
      } catch {
        // 轮询偶发失败不打断流程，下一轮再查
      }
    }, 3000);
    return () => { stopped = true; clearInterval(timer); };
  }, [payFlow, load]);

  async function dropPayFlow() {
    if (!payFlow) return;
    const id = payFlow.order.id;
    setPayFlow(null);
    try {
      await api(`/wallet/orders/${id}/cancel`, { method: "POST", body: "{}" });
      setNotice("订单已取消");
      await load();
    } catch {
      // 已支付或已取消时不用报错
    }
  }

  async function grant() {
    setBusy("grant"); setError(""); setNotice("");
    try {
      const amount = Number(grantAmount);
      await api("/wallet/admin/grant", { method: "POST", body: JSON.stringify({ userId: grantUser, amount, reason: grantReason }) });
      setNotice(amount > 0 ? `已赠予 ${amount} 积分` : `已扣减 ${Math.abs(amount)} 积分`);
      setGrantUser("");
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  async function createNewPkg() {
    setBusy("pkg"); setError(""); setNotice("");
    try {
      await api("/wallet/admin/packages", { method: "POST", body: JSON.stringify({
        code: newPkg.code, name: newPkg.name, credits: Number(newPkg.credits),
        priceCents: Number(newPkg.priceCents), description: newPkg.description, sortOrder: Number(newPkg.sortOrder),
      }) });
      setNotice("套餐已创建");
      setNewPkg({ code: "", name: "", credits: "500", priceCents: "3900", description: "", sortOrder: "50" });
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  async function togglePkg(pkg: Package) {
    setBusy(pkg.code); setError(""); setNotice("");
    try {
      await api(`/wallet/admin/packages/${pkg.code}`, { method: "PATCH", body: JSON.stringify({ status: pkg.status === "active" ? "off" : "active" }) });
      setNotice(pkg.status === "active" ? "套餐已下架" : "套餐已上架");
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  async function adminPay(order: Order) {
    setBusy(order.id); setError(""); setNotice("");
    try {
      await api(`/wallet/admin/orders/${order.id}/pay`, { method: "POST", body: "{}" });
      setNotice("订单已确认，积分已到账");
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  if (me === undefined) return <main className="page"><div className="panel">正在加载钱包…</div></main>;
  if (me === null) return (
    <main className="page">
      <div className="panel userempty">
        <h1>需要登录</h1>
        <p className="muted">积分钱包绑定在账号密码登录的用户上。</p>
        <Link className="topcta" href="/login">去登录 →</Link>
      </div>
    </main>
  );

  const isAdmin = me.role === "admin";

  return (
    <main className="page walletpage">
      <div className="page-head">
        <div>
          <h1>积分钱包</h1>
          <p className="muted">注册即送 100 积分，生成图片 / 视频时按次扣除；购买积分包后立即到账。</p>
        </div>
        <span className="spacer" />
        <button className="actbtn" onClick={() => void load()}>刷新</button>
      </div>

      {error && <div className="autherr">{error}</div>}
      {notice && !error && <div className="usernotice">{notice}</div>}

      <section className="wallet-hero">
        <div className="wallet-balance">
          <small>当前余额</small>
          <strong>{account?.balance ?? 0}</strong>
          <span>积分</span>
        </div>
        <div className="wallet-hero-side">
          <div><span>账户</span><b>{me.displayName || me.username}</b></div>
          <div><span>开通时间</span><b>{fmt(account?.createdAt ?? null)}</b></div>
        </div>
      </section>

      <h2 className="wallet-h2">购买积分包</h2>
      <section className="pkggrid">
        {packages.map((p) => (
          <article key={p.id} className={`pkgcard${p.status === "off" ? " off" : ""}`}>
            <div className="pkghead"><b>{p.name}</b><span>{p.credits} 积分</span></div>
            <div className="pkgprice">{p.priceLabel}</div>
            <p className="muted">{p.description}</p>
            <div className="pkgacts">
              {pay.configured ? (
                pay.channels.map((c) => (
                  <button key={c.type} className="actbtn primary" disabled={busy === p.code} onClick={() => void buy(p, c.type)}>
                    {busy === p.code ? "处理中…" : c.label}
                  </button>
                ))
              ) : (
                <button className="actbtn primary" disabled={busy === p.code} onClick={() => void buy(p)}>
                  {busy === p.code ? "处理中…" : "立即兑换（模拟）"}
                </button>
              )}
            </div>
          </article>
        ))}
        {!packages.length && <div className="panel muted">暂无在售积分包</div>}
      </section>
      {!pay.configured && pay.hint && <p className="payhint">{pay.hint}</p>}

      <div className="wallettwo">
        <section className="panel">
          <h2>积分流水</h2>
          <table>
            <thead><tr><th>时间</th><th>说明</th><th>变动</th><th>余额</th></tr></thead>
            <tbody>
              {ledger.map((l) => (
                <tr key={l.id}>
                  <td>{fmt(l.createdAt)}</td>
                  <td>{l.reason}</td>
                  <td className={l.delta > 0 ? "wallet-plus" : "wallet-minus"}>{l.delta > 0 ? "+" : ""}{l.delta}</td>
                  <td>{l.balanceAfter}</td>
                </tr>
              ))}
              {!ledger.length && <tr><td colSpan={4} className="muted">暂无流水</td></tr>}
            </tbody>
          </table>
        </section>
        <section className="panel">
          <h2>我的订单</h2>
          <table>
            <thead><tr><th>订单号</th><th>套餐</th><th>积分</th><th>金额</th><th>状态</th><th>时间</th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="font-mono">{o.orderNo.slice(-10)}</td>
                  <td>{o.packageName}</td>
                  <td>+{o.credits}</td>
                  <td>{o.priceLabel}</td>
                  <td><span className={`userbadge ${o.status}`}>{statusText[o.status] ?? o.status}</span></td>
                  <td>{fmt(o.createdAt)}</td>
                </tr>
              ))}
              {!orders.length && <tr><td colSpan={6} className="muted">暂无订单</td></tr>}
            </tbody>
          </table>
        </section>
      </div>

      {payFlow && (
        <div className="paymask" role="dialog" aria-modal="true">
          <div className="paybox">
            <div className="paybox-head">
              <h2>完成支付</h2>
              <button className="payclose" onClick={() => void dropPayFlow()} aria-label="关闭">×</button>
            </div>
            <p className="paymeta">{payFlow.order.packageName} · +{payFlow.order.credits} 积分</p>
            <div className="payamount">{payFlow.order.priceLabel}</div>
            {payFlow.qrCode && /^https?:/.test(payFlow.qrCode) && (
              <img className="payqr" src={payFlow.qrCode} alt="支付二维码" />
            )}
            {payFlow.qrCode && !/^https?:/.test(payFlow.qrCode) && <div className="paycode">{payFlow.qrCode}</div>}
            <div className="payacts">
              <a className="actbtn primary" href={payFlow.payUrl} target="_blank" rel="noreferrer">打开收银台 ↗</a>
              <button className="actbtn" onClick={() => void dropPayFlow()}>取消订单</button>
            </div>
            <p className="muted">订单号 {payFlow.order.orderNo}</p>
            <p className="paywait">等待支付结果…到账后自动刷新余额（每 3 秒查询一次）</p>
          </div>
        </div>
      )}

      {isAdmin && (
        <>
          <h2 className="wallet-h2">管理面板</h2>
          <section className="wallet-stats">
            <div><small>开户用户</small><b>{stats?.accounts ?? 0}</b></div>
            <div><small>发放中积分</small><b>{stats?.totalBalance ?? 0}</b></div>
            <div><small>已支付订单</small><b>{stats?.paidOrders ?? 0}</b></div>
            <div><small>待支付订单</small><b>{stats?.pendingOrders ?? 0}</b></div>
            <div><small>累计收入</small><b>¥{((stats?.revenueCents ?? 0) / 100).toFixed(2)}</b></div>
          </section>

          <div className="wallettwo">
            <section className="panel">
              <h2>赠分 / 扣分</h2>
              <div className="fieldgrid">
                <label className="f"><span>用户 ID</span><input value={grantUser} onChange={(e) => setGrantUser(e.target.value)} placeholder="从下方账户列表复制" /></label>
                <label className="f"><span>积分（负数扣分）</span><input type="number" value={grantAmount} onChange={(e) => setGrantAmount(e.target.value)} /></label>
              </div>
              <label className="f"><span>原因</span><input value={grantReason} onChange={(e) => setGrantReason(e.target.value)} /></label>
              <div className="cardacts"><button className="actbtn primary" disabled={busy === "grant" || !grantUser} onClick={() => void grant()}>{busy === "grant" ? "处理中…" : "确认调整"}</button></div>
            </section>
            <section className="panel">
              <h2>新建积分包</h2>
              <div className="fieldgrid">
                <label className="f"><span>编码</span><input value={newPkg.code} onChange={(e) => setNewPkg({ ...newPkg, code: e.target.value })} placeholder="starter" /></label>
                <label className="f"><span>名称</span><input value={newPkg.name} onChange={(e) => setNewPkg({ ...newPkg, name: e.target.value })} /></label>
                <label className="f"><span>积分</span><input type="number" value={newPkg.credits} onChange={(e) => setNewPkg({ ...newPkg, credits: e.target.value })} /></label>
                <label className="f"><span>价格（分）</span><input type="number" value={newPkg.priceCents} onChange={(e) => setNewPkg({ ...newPkg, priceCents: e.target.value })} /></label>
              </div>
              <label className="f"><span>说明</span><input value={newPkg.description} onChange={(e) => setNewPkg({ ...newPkg, description: e.target.value })} /></label>
              <div className="cardacts"><button className="actbtn primary" disabled={busy === "pkg"} onClick={() => void createNewPkg()}>{busy === "pkg" ? "处理中…" : "创建套餐"}</button></div>
            </section>
          </div>

          <section className="panel">
            <h2>用户积分账户</h2>
            <table>
              <thead><tr><th>用户</th><th>邮箱</th><th>余额</th><th>用户 ID</th></tr></thead>
              <tbody>
                {adminAccounts.map((a) => (
                  <tr key={a.userId}>
                    <td>{a.displayName || a.username}</td><td>{a.email}</td><td><b>{a.balance}</b></td>
                    <td><button className="actbtn" onClick={() => setGrantUser(a.userId)}>选择赠分</button></td>
                  </tr>
                ))}
                {!adminAccounts.length && <tr><td colSpan={4} className="muted">暂无账户</td></tr>}
              </tbody>
            </table>
          </section>

          <section className="panel">
            <h2>套餐管理</h2>
            <table>
              <thead><tr><th>编码</th><th>名称</th><th>积分</th><th>价格</th><th>状态</th><th>操作</th></tr></thead>
              <tbody>
                {adminPackages.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono">{p.code}</td><td>{p.name}</td><td>{p.credits}</td><td>{p.priceLabel}</td>
                    <td><span className={`userbadge ${p.status === "active" ? "active" : "disabled"}`}>{p.status === "active" ? "在售" : "下架"}</span></td>
                    <td><button className="actbtn" disabled={busy === p.code} onClick={() => void togglePkg(p)}>{p.status === "active" ? "下架" : "上架"}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="wallettwo">
            <section className="panel">
              <h2>全部订单</h2>
              <table>
                <thead><tr><th>订单号</th><th>用户</th><th>积分</th><th>金额</th><th>状态</th><th>操作</th></tr></thead>
                <tbody>
                  {adminOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="font-mono">{o.orderNo.slice(-10)}</td><td className="font-mono">{o.userId.slice(0, 8)}</td>
                      <td>+{o.credits}</td><td>{o.priceLabel}</td>
                      <td><span className={`userbadge ${o.status}`}>{statusText[o.status] ?? o.status}</span></td>
                      <td>{o.status === "pending" && <button className="actbtn" disabled={busy === o.id} onClick={() => void adminPay(o)}>确认到账</button>}</td>
                    </tr>
                  ))}
                  {!adminOrders.length && <tr><td colSpan={6} className="muted">暂无订单</td></tr>}
                </tbody>
              </table>
            </section>
            <section className="panel">
              <h2>全站流水</h2>
              <table>
                <thead><tr><th>时间</th><th>用户</th><th>说明</th><th>变动</th></tr></thead>
                <tbody>
                  {adminLedger.map((l) => (
                    <tr key={l.id}>
                      <td>{fmt(l.createdAt)}</td><td className="font-mono">{l.userId.slice(0, 8)}</td><td>{l.reason}</td>
                      <td className={l.delta > 0 ? "wallet-plus" : "wallet-minus"}>{l.delta > 0 ? "+" : ""}{l.delta}</td>
                    </tr>
                  ))}
                  {!adminLedger.length && <tr><td colSpan={4} className="muted">暂无流水</td></tr>}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </main>
  );
}
