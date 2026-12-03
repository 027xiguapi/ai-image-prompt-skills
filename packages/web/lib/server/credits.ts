/**
 * 积分账户：按 QQ openid 记账，数据落在 studio/accounts.json。
 *
 * 设计取舍：
 * - 登录用户才有积分账户；未登录用户保持原有匿名可用行为，不扣费。
 * - 写操作串行化 + 原子落盘，避免并发请求丢更新。
 * - 生成类接口成功后才扣费，余额不足在入口拦截。
 */
import { randomBytes, randomInt } from "node:crypto";
import { rename, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface LedgerEntry {
  at: string;
  delta: number;
  reason: string;
  balance: number;
  ref?: string;
}

/** 邀请关系：谁把我拉进来的（只在首次登录时写入，之后不再变） */
export interface InviteRef {
  code: string;
  openid: string;
  nickname: string;
  at: string;
}

export interface CreditAccount {
  openid: string;
  nickname: string;
  avatar: string;
  credits: number;
  createdAt: string;
  lastLoginAt: string;
  ledger: LedgerEntry[];
  /** 我自己的邀请码，老账户在下次 ensure 时补齐 */
  inviteCode?: string;
  invitedBy?: InviteRef;
}

/** 邀请码字符集：去掉容易看错的 0/O/I/1 */
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newInviteCode(): string {
  let out = "";
  for (let i = 0; i < 8; i++) out += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return out;
}

/** 兜底码：随机性更强，用于 8 位码连续撞号时 */
function fallbackCode(): string {
  return randomBytes(6).toString("hex").toUpperCase();
}

interface AccountsDoc {
  version: 1;
  accounts: Record<string, CreditAccount>;
}

/** 新用户注册赠送 */
export const INITIAL_CREDITS = 100;
/** 各生成类接口的成功扣费；未列出的接口不扣 */
export const COSTS: Record<string, number> = {
  "/compose": 1,
  "/generate": 2,
  "/run": 2,
  "/remix": 3,
  "/relight": 2,
};

const EMPTY: AccountsDoc = { version: 1, accounts: {} };

export class CreditsStore {
  private readonly path: string;
  private cache: AccountsDoc | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(dir: string) {
    this.path = join(dir, "accounts.json");
  }

  private async load(): Promise<AccountsDoc> {
    if (this.cache) return this.cache;
    try {
      const raw = await readFile(this.path, "utf8");
      const doc = JSON.parse(raw) as AccountsDoc;
      this.cache = doc?.version === 1 && doc.accounts ? doc : { ...EMPTY };
    } catch {
      this.cache = { ...EMPTY };
    }
    return this.cache!;
  }

  private async save(doc: AccountsDoc): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    await rename(tmp, this.path);
    this.cache = doc;
  }

  /** 串行执行一段读写事务，返回其结果 */
  private async tx<T>(fn: (doc: AccountsDoc) => T | Promise<T>): Promise<T> {
    const run = this.queue.then(async () => fn(await this.load()));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** 登录时确保账户存在（新用户送初始积分），并更新资料与登录时间 */
  ensure(
    openid: string,
    profile: { nickname: string; avatar: string },
    opts: { invite?: string } = {},
  ): Promise<CreditAccount> {
    return this.tx(async (doc) => {
      const now = new Date().toISOString();
      const existing = doc.accounts[openid];
      if (existing) {
        existing.nickname = profile.nickname || existing.nickname;
        existing.avatar = profile.avatar || existing.avatar;
        existing.lastLoginAt = now;
        if (!existing.inviteCode) existing.inviteCode = this.uniqueCode(doc);
        await this.save(doc);
        return existing;
      }

      // 新账户：先把自己的邀请码占好，再尝试绑定邀请人
      const referrer = opts.invite ? this.findByCode(doc, opts.invite) : undefined;
      const account: CreditAccount = {
        openid,
        nickname: profile.nickname,
        avatar: profile.avatar,
        credits: INITIAL_CREDITS,
        createdAt: now,
        lastLoginAt: now,
        inviteCode: this.uniqueCode(doc),
        ledger: [{ at: now, delta: INITIAL_CREDITS, reason: "注册赠送", balance: INITIAL_CREDITS }],
        ...(referrer && referrer.openid !== openid
          ? {
              invitedBy: {
                code: referrer.inviteCode!,
                openid: referrer.openid,
                nickname: referrer.nickname,
                at: now,
              },
            }
          : {}),
      };
      doc.accounts[openid] = account;
      await this.save(doc);
      return account;
    });
  }

  private findByCode(doc: AccountsDoc, code: string): CreditAccount | undefined {
    const want = code.trim().toUpperCase();
    if (!want) return undefined;
    return Object.values(doc.accounts).find((a) => (a.inviteCode ?? "").toUpperCase() === want);
  }

  private uniqueCode(doc: AccountsDoc): string {
    const used = new Set(Object.values(doc.accounts).map((a) => (a.inviteCode ?? "").toUpperCase()));
    for (let i = 0; i < 20; i++) {
      const code = newInviteCode();
      if (!used.has(code)) return code;
    }
    // 极端情况下退回长码，绝不会重复到无法区分
    for (let i = 0; i < 20; i++) {
      const code = fallbackCode().slice(0, 8);
      if (!used.has(code)) return code;
    }
    return fallbackCode();
  }

  /** 邀请概览：我的邀请码 + 通过我首次登录的人（只统计新账户） */
  inviteSummary(openid: string): Promise<{
    code: string;
    count: number;
    invitedBy: InviteRef | null;
    invitees: { openid: string; nickname: string; avatar: string; at: string }[];
  }> {
    return this.tx(async (doc) => {
      const me = doc.accounts[openid];
      if (!me) throw new Error("账户不存在");
      if (!me.inviteCode) {
        me.inviteCode = this.uniqueCode(doc);
        await this.save(doc);
      }
      const invitees = Object.values(doc.accounts)
        .filter((a) => a.invitedBy?.openid === openid)
        .sort((a, b) => (b.invitedBy!.at > a.invitedBy!.at ? 1 : -1))
        .map((a) => ({
          openid: a.openid,
          nickname: a.nickname,
          avatar: a.avatar,
          at: a.invitedBy!.at,
        }));
      return { code: me.inviteCode, count: invitees.length, invitedBy: me.invitedBy ?? null, invitees };
    });
  }

  /** 校验邀请码，返回邀请人公开资料；无效返回 null */
  verifyInvite(code: string): Promise<{ openid: string; nickname: string; avatar: string } | null> {
    return this.tx((doc) => {
      const referrer = this.findByCode(doc, code);
      return referrer ? { openid: referrer.openid, nickname: referrer.nickname, avatar: referrer.avatar } : null;
    });
  }

  get(openid: string): Promise<CreditAccount | undefined> {
    return this.tx((doc) => doc.accounts[openid]);
  }

  /** 余额是否够扣 */
  canCharge(openid: string, cost: number): Promise<boolean> {
    return this.tx((doc) => (doc.accounts[openid]?.credits ?? 0) >= cost);
  }

  /** 成功后扣费并记流水 */
  charge(openid: string, cost: number, reason: string, ref?: string): Promise<CreditAccount | null> {
    return this.tx(async (doc) => {
      const account = doc.accounts[openid];
      if (!account || account.credits < cost) return null;
      account.credits -= cost;
      account.ledger.unshift({
        at: new Date().toISOString(),
        delta: -cost,
        reason,
        balance: account.credits,
        ...(ref ? { ref } : {}),
      });
      account.ledger = account.ledger.slice(0, 200);
      await this.save(doc);
      return account;
    });
  }

  /** 管理用途：赠分（保留给后续充值入口，当前无 UI） */
  grant(openid: string, amount: number, reason: string): Promise<CreditAccount | null> {
    return this.tx(async (doc) => {
      const account = doc.accounts[openid];
      if (!account || amount <= 0) return null;
      account.credits += amount;
      account.ledger.unshift({ at: new Date().toISOString(), delta: amount, reason, balance: account.credits });
      account.ledger = account.ledger.slice(0, 200);
      await this.save(doc);
      return account;
    });
  }
}
