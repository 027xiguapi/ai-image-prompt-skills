"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

type User = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: "admin" | "user";
  status: "active" | "disabled";
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
};

type Audit = {
  id: string;
  action: string;
  actorId: string | null;
  targetId: string | null;
  detail: unknown;
  createdAt: string;
};

type FormState = {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: "admin" | "user";
  status: "active" | "disabled";
};

const EMPTY: FormState = { username: "", email: "", displayName: "", password: "", role: "user", status: "active" };

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("zh-CN", { hour12: false }) : "—");

export function UsersView() {
  const [me, setMe] = useState<User | null | undefined>(undefined);
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [admins, setAdmins] = useState(0);
  const [disabled, setDisabled] = useState(0);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [limit] = useState(20);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (q) query.set("q", q);
    if (role) query.set("role", role);
    if (status) query.set("status", status);
    try {
      const [list, logs] = await Promise.all([
        api<{ users: User[]; total: number; admins: number; disabled: number }>(`/users?${query}`),
        api<{ items: Audit[] }>("/audit?limit=8"),
      ]);
      setUsers(list.users);
      setTotal(list.total);
      setAdmins(list.admins);
      setDisabled(list.disabled);
      setAudit(logs.items);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [q, role, status, offset, limit]);

  useEffect(() => {
    api<{ user: User | null }>("/auth/me")
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    if (me?.role === "admin") void load();
  }, [me, load]);

  function openCreate() {
    setForm(EMPTY);
    setEditing("new");
    setError("");
    setNotice("");
  }

  function openEdit(user: User) {
    setForm({
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      password: "",
      role: user.role,
      status: user.status,
    });
    setEditing(user);
    setError("");
    setNotice("");
  }

  async function save() {
    if (!editing) return;
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        username: form.username,
        email: form.email,
        displayName: form.displayName,
        role: form.role,
        status: form.status,
      };
      if (form.password) body.password = form.password;
      if (editing === "new") {
        await api("/users", { method: "POST", body: JSON.stringify({ ...body, password: form.password }) });
        setNotice("用户已创建");
      } else {
        await api(`/users/${editing.id}`, { method: "PATCH", body: JSON.stringify(body) });
        setNotice("用户已更新");
      }
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(user: User) {
    setBusy(true);
    setError("");
    try {
      await api(`/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: user.status === "active" ? "disabled" : "active" }),
      });
      setNotice(user.status === "active" ? "账号已停用" : "账号已启用");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(user: User) {
    if (!window.confirm(`确认删除用户「${user.username}」？该操作不可恢复。`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/users/${user.id}`, { method: "DELETE" });
      setNotice("用户已删除");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  if (me === undefined) return <main className="page"><div className="panel">正在检查登录状态…</div></main>;
  if (!me) {
    return (
      <main className="page">
        <div className="panel userempty">
          <h1>需要登录</h1>
          <p className="muted">用户管理仅对已登录用户开放。</p>
          <Link className="topcta" href="/login">去登录 →</Link>
        </div>
      </main>
    );
  }
  if (me.role !== "admin") {
    return (
      <main className="page">
        <div className="panel userempty">
          <h1>需要管理员权限</h1>
          <p className="muted">当前账号「{me.username}」没有用户管理权限。</p>
          <button onClick={logout}>退出登录</button>
        </div>
      </main>
    );
  }

  return (
    <main className="page userpage">
      <div className="page-head">
        <div>
          <h1>用户管理</h1>
          <p className="muted">PostgreSQL 持久化 · 共 {total} 位用户，{admins} 位管理员，{disabled} 位已停用</p>
        </div>
        <span className="spacer" />
        <button className="actbtn" onClick={() => void load()}>刷新</button>
        <button className="actbtn primary" onClick={openCreate}>+ 新建用户</button>
      </div>

      {error && <div className="autherr">{error}</div>}
      {notice && !error && <div className="usernotice">{notice}</div>}

      <section className="panel userfilter">
        <input value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} placeholder="搜索用户名 / 邮箱 / 显示名" />
        <select value={role} onChange={(e) => { setRole(e.target.value); setOffset(0); }}>
          <option value="">全部角色</option>
          <option value="admin">管理员</option>
          <option value="user">普通用户</option>
        </select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}>
          <option value="">全部状态</option>
          <option value="active">正常</option>
          <option value="disabled">已停用</option>
        </select>
      </section>

      <section className="panel usertable">
        <table>
          <thead>
            <tr>
              <th>用户</th><th>邮箱</th><th>角色</th><th>状态</th><th>最后登录</th><th>创建时间</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.displayName || u.username}</b>
                  <br />
                  <small className="muted">@{u.username}</small>
                </td>
                <td>{u.email}</td>
                <td><span className={`userbadge ${u.role}`}>{u.role === "admin" ? "管理员" : "用户"}</span></td>
                <td><span className={`userbadge ${u.status}`}>{u.status === "active" ? "正常" : "停用"}</span></td>
                <td>{fmt(u.lastLoginAt)}</td>
                <td>{fmt(u.createdAt)}</td>
                <td>
                  <div className="cardacts">
                    <button className="actbtn" onClick={() => openEdit(u)}>编辑</button>
                    <button className="actbtn" onClick={() => void toggle(u)} disabled={busy || u.id === me.id}>
                      {u.status === "active" ? "停用" : "启用"}
                    </button>
                    <button className="actbtn danger" onClick={() => void remove(u)} disabled={busy || u.id === me.id}>删除</button>
                  </div>
                </td>
              </tr>
            ))}
            {!users.length && <tr><td colSpan={7} className="muted">没有匹配的用户</td></tr>}
          </tbody>
        </table>
        <div className="userpager">
          <button className="actbtn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>上一页</button>
          <span className="muted">{total ? `${offset + 1}–${Math.min(offset + limit, total)} / ${total}` : "0 / 0"}</span>
          <button className="actbtn" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>下一页</button>
        </div>
      </section>

      <section className="panel useraudit">
        <h2>最近操作</h2>
        {audit.length ? (
          <ul>
            {audit.map((a) => (
              <li key={a.id}>
                <span className="userbadge">{a.action}</span>
                <span className="muted">{a.actorId?.slice(0, 8) ?? "系统"}</span>
                <span>{fmt(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">暂无操作记录</p>
        )}
      </section>

      {editing && (
        <div className="modalback" onClick={() => setEditing(null)}>
          <div className="modal userform" onClick={(e) => e.stopPropagation()}>
            <h2>{editing === "new" ? "新建用户" : `编辑 · ${editing.username}`}</h2>
            <label className="f"><span>用户名</span><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label>
            <label className="f"><span>邮箱</span><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label className="f"><span>显示名</span><input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
            <label className="f">
              <span>{editing === "new" ? "密码" : "新密码（留空不改）"}</span>
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>
            <div className="fieldgrid">
              <label className="f"><span>角色</span>
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as FormState["role"] })}>
                  <option value="user">用户</option><option value="admin">管理员</option>
                </select>
              </label>
              <label className="f"><span>状态</span>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as FormState["status"] })}>
                  <option value="active">正常</option><option value="disabled">停用</option>
                </select>
              </label>
            </div>
            {error && <div className="autherr">{error}</div>}
            <div className="cardacts">
              <button className="actbtn primary" onClick={() => void save()} disabled={busy}>保存</button>
              <button className="actbtn" onClick={() => setEditing(null)}>取消</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
