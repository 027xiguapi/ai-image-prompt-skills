"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, codeOf, fmtBytes } from "@/lib/api";
import type { GalleryEntry } from "@/lib/types";
import { useToast } from "@/components/Toast";

export function SnapshotsView() {
  const { toast, toastView } = useToast();
  const [label, setLabel] = useState("v1");
  const [note, setNote] = useState("");
  const [snaps, setSnaps] = useState<GalleryEntry[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api<{ snapshots: GalleryEntry[] }>("/snapshots?limit=30");
      setSnaps(res.snapshots || []);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setBusy(true);
    try {
      const res = await api<{ entry: GalleryEntry }>("/snapshots", {
        method: "POST",
        body: JSON.stringify({ label: label || `snap-${Date.now()}`, note: note || undefined }),
      });
      toast(`快照已保存：${res.entry.id}`);
      await load();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>快照</h1>
          <p className="desc">一次快照记下画廊指针与编辑栈，回滚时整条历史一起回去。</p>
        </div>
        <span className="spacer" />
        <span className="hint">{snaps.length} 条</span>
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="row">
          <label className="f">
            快照名
            <input value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label className="f" style={{ maxWidth: 320 }}>
            备注
            <input value={note} placeholder="可选：说明这次存档的意图" onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="primary" onClick={() => void save()} disabled={busy}>
            {busy ? "保存中…" : "保存快照"}
          </button>
          <button onClick={() => void load()}>刷新列表</button>
        </div>

        <div className="list" style={{ marginTop: 12, maxHeight: 460 }}>
          {snaps.length === 0 ? (
            <span className="hint">还没有快照。</span>
          ) : (
            snaps.map((s, i) => (
              <div className="item" key={s.id}>
                <span className="chip">{codeOf(i)}</span>
                <div className="grow">
                  {s.note || s.id} <span className="hint">{s.createdAt}</span>
                </div>
                <span className="hint">{fmtBytes(s.bytes)}</span>
                <Link className="navpill" href={`/tools?id=${encodeURIComponent(s.id)}`}>
                  查看
                </Link>
              </div>
            ))
          )}
        </div>
      </div>
      {toastView}
    </section>
  );
}
