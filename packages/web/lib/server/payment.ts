/**
 * 充值支付适配层：易支付（彩虹易支付同协议）聚合渠道。
 *
 * 只做三件事：给订单生成支付地址、校验异步通知签名、校验回跳签名。
 * 密钥只从环境变量读取，配置不全时 isPayConfigured() 返回 false，
 * 钱包接口据此退回「模拟支付」，不影响开发环境与现有流程。
 *
 * 环境变量：
 *   EPAY_URL        易支付站点根地址，如 https://pay.example.com（不带 /mapi.php）
 *   EPAY_PID        商户 ID
 *   EPAY_KEY        商户密钥（参与 MD5 签名，绝不写日志）
 *   EPAY_ENDPOINT   可选，自定义下单端点，默认 `${EPAY_URL}/mapi.php`
 *   EPAY_CHANNELS   可选，开放渠道，逗号分隔，默认 alipay,wxpay
 *   EPAY_NOTIFY_BASE 可选，对外可访问的站点根地址；用于拼回调地址，缺省取请求 origin
 */
import { createHash } from "node:crypto";
import { UserError } from "./users";

export type PayChannel = "alipay" | "wxpay" | "qqpay";

const CHANNEL_LABEL: Record<PayChannel, string> = {
  alipay: "支付宝",
  wxpay: "微信支付",
  qqpay: "QQ 钱包",
};

export type PayConfig = {
  pid: string;
  key: string;
  endpoint: string;
  channels: Array<{ type: PayChannel; label: string }>;
  notifyBase?: string;
};

function env(...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = process.env[k]?.trim();
    if (v) return v;
  }
  return undefined;
}

/** 支付渠道配置；缺 pid/key/url 任一则视为未配置 */
export function payConfig(): PayConfig | null {
  const base = env("EPAY_URL", "MT_PAY_URL")?.replace(/\/+$/, "");
  const pid = env("EPAY_PID", "MT_PAY_PID");
  const key = env("EPAY_KEY", "MT_PAY_KEY");
  if (!base || !pid || !key) return null;

  const endpoint = env("EPAY_ENDPOINT", "MT_PAY_ENDPOINT") ?? `${base}/mapi.php`;
  const raw = env("EPAY_CHANNELS", "MT_PAY_CHANNELS") ?? "alipay,wxpay";
  const channels = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is PayChannel => s === "alipay" || s === "wxpay" || s === "qqpay")
    .map((type) => ({ type, label: CHANNEL_LABEL[type] }));

  return {
    pid,
    key,
    endpoint,
    channels: channels.length ? channels : [{ type: "alipay", label: "支付宝" }],
    notifyBase: env("EPAY_NOTIFY_BASE", "MT_PAY_NOTIFY_BASE")?.replace(/\/+$/, ""),
  };
}

export function isPayConfigured(): boolean {
  return payConfig() !== null;
}

/** 给前端看的能力描述，不含任何密钥 */
export function payStatus(origin?: string): {
  configured: boolean;
  channels: Array<{ type: string; label: string }>;
  hint: string;
} {
  const cfg = payConfig();
  if (!cfg) {
    return {
      configured: false,
      channels: [],
      hint: "未配置易支付：在 packages/web/.env.local 填 EPAY_URL / EPAY_PID / EPAY_KEY 后重启服务，当前为模拟支付。",
    };
  }
  return {
    configured: true,
    channels: cfg.channels,
    hint: origin ? `支付回调：${notifyUrl(cfg, origin)}` : "",
  };
}

/** 参数按字典序拼 k=v&…，末尾直连密钥做 MD5（易支付标准签名） */
export function epaySign(params: Record<string, string | number | undefined>, key: string): string {
  const str = Object.entries(params)
    .filter(([k, v]) => k !== "sign" && k !== "sign_type" && v !== undefined && v !== null && String(v) !== "")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return createHash("md5").update(str + key).digest("hex");
}

/** 校验易支付签名；大小写不敏感，缺 sign 视为不合法 */
export function epayVerify(params: Record<string, string>, key: string): boolean {
  const sign = (params.sign ?? "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(sign)) return false;
  return epaySign(params, key) === sign;
}

export function notifyUrl(cfg: PayConfig, origin: string): string {
  return `${cfg.notifyBase ?? origin.replace(/\/+$/, "")}/api/wallet/epay/notify`;
}

export function returnUrl(cfg: PayConfig, origin: string): string {
  return `${cfg.notifyBase ?? origin.replace(/\/+$/, "")}/api/wallet/epay/return`;
}

export type CreatedPayment = { payUrl: string; qrCode?: string; tradeNo?: string; channel: string };

/**
 * 调易支付 mapi 下单，拿收银台/二维码地址。
 * mapi.php 正常返回 { code: 1, payurl: "...", qr_code?: "..." }；失败时 code != 1 且带 msg。
 */
export async function epayCreatePayment(input: {
  orderNo: string;
  money: string;
  name: string;
  channel: PayChannel | string;
  origin: string;
  timeoutMs?: number;
}): Promise<CreatedPayment> {
  const cfg = payConfig();
  if (!cfg) throw new UserError("未配置支付渠道", 503);

  const params = {
    pid: cfg.pid,
    type: input.channel,
    out_trade_no: input.orderNo,
    notify_url: notifyUrl(cfg, input.origin),
    return_url: returnUrl(cfg, input.origin),
    name: input.name.slice(0, 60),
    money: input.money,
    sign_type: "MD5",
  };
  const signed = { ...params, sign: epaySign(params, cfg.key) };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 15_000);
  let res: Response;
  try {
    res = await fetch(cfg.endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(signed).toString(),
      signal: controller.signal,
      redirect: "manual",
      cache: "no-store",
    });
  } catch (e) {
    throw new UserError(`支付网关请求失败：${(e as Error).message}`, 502);
  } finally {
    clearTimeout(timer);
  }

  const text = (await res.text()).trim();
  let body: { code?: number | string; msg?: string; payurl?: string; qr_code?: string; trade_no?: string } = {};
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    // 少数站点下单端点直接 302/返回 HTML 收银台
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (loc) return { payUrl: loc, channel: String(input.channel) };
    }
    throw new UserError(`支付网关返回无法解析（HTTP ${res.status}）：${text.slice(0, 120)}`, 502);
  }

  if (Number(body.code) !== 1) {
    throw new UserError(body.msg || `支付网关下单失败（HTTP ${res.status}）`, 502);
  }
  const payUrl = body.payurl || body.qr_code;
  if (!payUrl) throw new UserError("支付网关未返回支付地址", 502);
  return { payUrl, qrCode: body.qr_code, tradeNo: body.trade_no, channel: String(input.channel) };
}

/** 异步通知参数 → 普通对象（URLSearchParams 转 Record） */
export function notifyParams(url: URL): Record<string, string> {
  const out: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

/** 易支付要求的纯文本应答 */
export function epayAck(): Response {
  return new Response("success", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export function epayFail(reason: string): Response {
  return new Response(`fail: ${reason}`, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
}
