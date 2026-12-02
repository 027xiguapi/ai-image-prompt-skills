"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

type KeyItem = {
  id: string;
  name: string;
  prefix: string;
  requestCount: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type Model = { id: string; label: string; target: string };

type Me = { id: string; username: string; displayName: string; role: string };

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("zh-CN", { hour12: false }) : "—");

export function KeysView() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [items, setItems] = useState<KeyItem[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [cost, setCost] = useState(2);
  const [name, setName] = useState("我的应用");
  const [fresh, setFresh] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    try {
      const who = await api<{ user: Me | null }>("/auth/me");
      if (!who.user) {
        setMe(null);
        return;
      }
      setMe(who.user);
      const res = await api<{ items: KeyItem[]; models: Model[]; costPerImage: number }>("/keys");
      setItems(res.items);
      setModels(res.models);
      setCost(res.costPerImage);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy("create");
    setError("");
    try {
      const res = await api<{ key: KeyItem; secret: string }>("/keys", { method: "POST", body: JSON.stringify({ name }) });
      setFresh(res.secret);
      setItems((list) => [res.key, ...list]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const revoke = async (id: string) => {
    setBusy(id);
    try {
      await api(`/keys/${id}`, { method: "DELETE" });
      setItems((list) => list.map((k) => (k.id === id ? { ...k, revokedAt: new Date().toISOString() } : k)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setError("复制失败，请手动选中复制");
    }
  };

  if (me === undefined) return <main className="page"><p className="muted">加载中…</p></main>;

  if (!me) {
    return (
      <main className="page">
        <div className="page-head">
          <div>
            <h1>API 密钥</h1>
            <p className="desc">用 OpenAI 规则的 /v1 接口从外部程序调用平台的出图能力。</p>
          </div>
        </div>
        <div className="panel">
          <p>创建密钥需要先登录账号；密钥调用会按张扣除该账号的积分。</p>
          <p>
            <Link className="actbtn primary" href="/login">去登录</Link>
          </p>
        </div>
      </main>
    );
  }

  const baseUrl = typeof window === "undefined" ? "" : `${window.location.origin}/v1`;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>API 密钥</h1>
          <p className="desc">
            用密钥调用 <code>POST {baseUrl}/images/generations</code>（文生图）与{" "}
            <code>POST {baseUrl}/images/edits</code>（图生图）。请求与响应遵循 OpenAI 规则，可直接接 OpenAI SDK；
            每张图扣 {cost} 积分，失败不扣。
          </p>
        </div>
      </div>

      {error && <div className="panel" style={{ color: "#a33" }}>{error}</div>}

      <section className="panel">
        <h2>新建密钥</h2>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={48} placeholder="给这把密钥起个名字，如 我的小程序" style={{ minWidth: 240, flex: "1 1 240px" }} />
          <button className="actbtn primary" disabled={busy === "create"} onClick={() => void create()}>
            {busy === "create" ? "创建中…" : "创建"}
          </button>
        </div>

        {fresh && (
          <div className="panel" style={{ marginTop: 12, borderColor: "#c98352" }}>
            <b>密钥只显示这一次，请立刻保存：</b>
            <div className="font-mono" style={{ wordBreak: "break-all", margin: "8px 0" }}>{fresh}</div>
            <button className="actbtn" onClick={() => void copy(fresh)}>
              {copied === fresh ? "已复制" : "复制密钥"}
            </button>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>我的密钥</h2>
        <table>
          <thead>
            <tr><th>名称</th><th>前缀</th><th>调用次数</th><th>最近使用</th><th>创建时间</th><th>状态</th><th></th></tr>
          </thead>
          <tbody>
            {items.map((k) => (
              <tr key={k.id}>
                <td>{k.name}</td>
                <td className="font-mono">{k.prefix}…</td>
                <td>{k.requestCount}</td>
                <td>{fmt(k.lastUsedAt)}</td>
                <td>{fmt(k.createdAt)}</td>
                <td><span className={`userbadge ${k.revokedAt ? "disabled" : "active"}`}>{k.revokedAt ? "已吊销" : "可用"}</span></td>
                <td>
                  {!k.revokedAt && (
                    <button className="actbtn" disabled={busy === k.id} onClick={() => void revoke(k.id)}>
                      {busy === k.id ? "处理中…" : "吊销"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={7} className="muted">还没有密钥，创建一把就能接入。</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>可用模型</h2>
        <p className="muted">
          请求里的 <code>model</code> 填下表任一 id；也接受 <code>dall-e-3</code>、<code>gpt-image-1</code> 这类常见写法，
          会自动落到当前默认执行器。
        </p>
        <table>
          <thead><tr><th>model</th><th>说明</th><th>能力</th></tr></thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.id}><td className="font-mono">{m.id}</td><td>{m.label}</td><td>文生图 / 图生图</td></tr>
            ))}
            {!models.length && (
              <tr><td colSpan={3} className="muted">当前还没有配置真实图像执行器（只挂了 mock），接口会返回 503。</td></tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>调用示例</h2>
        <pre className="font-mono" style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{`curl ${baseUrl}/images/generations \\
  -H "Authorization: Bearer sk-mt-你的密钥" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${models[0]?.id ?? "gpt-image-1"}","prompt":"一只戴墨镜的柴犬，水彩风","size":"1024x1024","n":1}'`}</pre>
        <p className="muted">
          OpenAI SDK：把 <code>base_url</code> 指到 <code>{baseUrl || "/v1"}</code>、<code>api_key</code> 填上面这把密钥即可。
          <code>response_format</code> 支持 <code>url</code>（默认）与 <code>b64_json</code>；图生图用 multipart（字段
          <code>image</code> + <code>prompt</code>），也可以直接给 JSON <code>images: [{"{"}"image_url":"https://…"{"}"}]</code>。
        </p>
        <p className="muted">
          要逐张拿图，请求里加 <code>"stream": true</code>：响应变成 <code>text/event-stream</code>，每张完成推一条
          <code>image_generation.partial_succeeded</code>（编辑为 <code>image_edit.partial_succeeded</code>），全部结束推
          <code>.completed</code>，一张没成推 <code>error</code>。
        </p>
      </section>
    </main>
  );
}
