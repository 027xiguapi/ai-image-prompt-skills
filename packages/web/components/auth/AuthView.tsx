"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";

type Mode = "login" | "register";

export function AuthView() {
  const router = useRouter();
  const { loggedIn, user, configured: qqReady, hint: qqHint, login: qqLogin } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [qqBusy, setQqBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  /** QQ 登录是独立会话（mt_qq_session），授权后由 /qq/callback 写 cookie 并跳回首页 */
  async function submitQQ() {
    setError("");
    setNotice("");
    if (!qqReady) {
      setNotice(qqHint || "QQ 登录尚未配置：需要设置 QQ_APP_ID、QQ_APPKEY、QQ_REDIRECT_URI 后重启服务。");
      return;
    }
    setQqBusy(true);
    try {
      await qqLogin();
    } catch (e) {
      setError((e as Error).message);
      setQqBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const path = mode === "login" ? "/auth/login" : "/auth/register";
      const body =
        mode === "login"
          ? { email, password }
          : { username, email, password, displayName };
      await api(path, { method: "POST", body: JSON.stringify(body) });
      window.dispatchEvent(new Event("mf-auth-changed"));
      router.replace("/");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
  }

  return (
    <main className="page authpage">
      <div className="authcard">
        <div className="authside">
          <span className="mark">奶</span>
          <h2>欢迎回到奶茶圈</h2>
          <p>登录后可管理自己的账号，管理员还能维护整个工作台的用户与权限。</p>
          <ul className="authpoints">
            <li>会话保存在服务端，密码使用 scrypt 加盐哈希</li>
            <li>PostgreSQL 持久化，重启不丢数据</li>
            <li>角色与状态分离，停用即刻失效</li>
          </ul>
        </div>
        <div className="authmain">
          <div className="tabs">
            <button type="button" className={mode === "login" ? "on" : ""} onClick={() => switchMode("login")}>
              登录
            </button>
            <button type="button" className={mode === "register" ? "on" : ""} onClick={() => switchMode("register")}>
              注册
            </button>
          </div>
          <h1>{mode === "login" ? "登录账号" : "创建账号"}</h1>
          <p className="muted">{mode === "login" ? "用邮箱或用户名登录，也可以用 QQ 一键登录" : "第一个注册的账号会自动成为管理员"}</p>
          <form className="authform" onSubmit={submit}>
            {mode === "register" && (
              <>
                <label className="f">
                  <span>用户名</span>
                  <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="例如：xiaoming" required maxLength={32} />
                </label>
                <label className="f">
                  <span>显示名</span>
                  <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="选填" maxLength={64} />
                </label>
              </>
            )}
            <label className="f">
              <span>邮箱</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
            </label>
            <label className="f">
              <span>密码</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 8 位" required minLength={8} maxLength={128} />
            </label>
            {error && <div className="autherr">{error}</div>}
            <button type="submit" className="authsubmit" disabled={busy}>
              {busy ? "请稍候…" : mode === "login" ? "登录" : "注册并登录"}
            </button>
          </form>
          {mode === "login" && (
            <>
              <div className="authalt">
                <i />
                <span>或</span>
                <i />
              </div>
              <button type="button" className="qqauthbtn" onClick={() => void submitQQ()} disabled={qqBusy}>
                <span className="qqbadge">QQ</span>
                {qqBusy ? "正在跳转…" : "使用 QQ 登录"}
              </button>
              {notice && <div className="authnote">{notice}</div>}
              {loggedIn && (
                <div className="authwho">
                  已通过 QQ 登录：{user?.nickname || user?.openid}
                  <Link href="/">进入工作台 →</Link>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
