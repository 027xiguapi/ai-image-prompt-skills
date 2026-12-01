/**
 * 积分账户：按 QQ openid 记账，数据落在 studio/accounts.json。
 *
 * 设计取舍：
 * - 登录用户才有积分账户；未登录用户保持原有匿名可用行为，不扣费。
 * - 写操作串行化 + 原子落盘，避免并发请求丢更新。
 * - 生成类接口成功后才扣费，余额不足在入口拦截。
 */
import { rename, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface LedgerEntry {
  at: string;
  delta: number;
  reason: string;
  balance: number;
  ref?: string;
}

export interface CreditAccount {
  openid: string;
  nickname: string;
  avatar: string;
  credits: number;
  createdAt: string;
  lastLoginAt: string;
  ledger: LedgerEntry[];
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
  ensure(openid: string, profile: { nickname: string; avatar: string }): Promise<CreditAccount> {
    return this.tx(async (doc) => {
      const now = new Date().toISOString();
      const existing = doc.accounts[openid];
      const account: CreditAccount = existing ?? {
        openid,
        nickname: profile.nickname,
        avatar: profile.avatar,
        credits: INITIAL_CREDITS,
        createdAt: now,
        lastLoginAt: now,
        ledger: [{ at: now, delta: INITIAL_CREDITS, reason: "注册赠送", balance: INITIAL_CREDITS }],
      };
      if (existing) {
        account.nickname = profile.nickname || existing.nickname;
        account.avatar = profile.avatar || existing.avatar;
        account.lastLoginAt = now;
      }
      doc.accounts[openid] = account;
      await this.save(doc);
      return account;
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
