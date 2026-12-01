"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { EditOp, GalleryEntry, OpsRedoResult, OpsResult, OpsUndoResult } from "@/lib/types";
import { useToast } from "@/components/Toast";

const KINDS = [
  { id: "resize", label: "缩放" },
  { id: "crop", label: "裁切" },
  { id: "grade", label: "调色" },
  { id: "text", label: "文字" },
  { id: "remove", label: "擦除" },
];

export function OpsPanel({ entryId, onDone }: { entryId: string; onDone: (entry: GalleryEntry) => void }) {
  const { toast, toastView } = useToast();
  const [kind, setKind] = useState("resize");
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [w, setW] = useState(240);
  const [h, setH] = useState(240);
  const [brightness, setBrightness] = useState(1.15);
  const [saturation, setSaturation] = useState(1.1);
  const [text, setText] = useState("MediaForge");
  const [queue, setQueue] = useState<EditOp[]>([]);
  const [busy, setBusy] = useState(false);

  function buildOp(): EditOp | null {
    if (kind === "resize") return { op: "resize", width: w, height: h };
    if (kind === "crop") return { op: "crop", x, y, width: w, height: h };
    if (kind === "remove") return { op: "remove", x, y, width: w, height: h };
    if (kind === "grade") return { op: "grade", brightness, saturation };
    if (kind === "text") return { op: "text", text: text || "MediaForge", x, y, size: 32, color: "#2a2320" };
    return null;
  }

  function addOp() {
    const op = buildOp();
    if (!op) return;
    setQueue((q) => [...q, op]);
  }

  async function runOps() {
    if (!queue.length) return;
    setBusy(true);
    try {
      const res = await api<OpsResult>("/ops", {
        method: "POST",
        body: JSON.stringify({ assetId: entryId, ops: queue }),
      });
      toast(`编辑完成（栈 ${res.stackSize} 步）`);
      setQueue([]);
      onDone(res.entry);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function undoRedo(kindOf: "undo" | "redo") {
    setBusy(true);
    try {
      if (kindOf === "undo") {
        const res = await api<OpsUndoResult>("/ops", { method: "POST", body: JSON.stringify({ assetId: entryId, undo: true }) });
        toast(res.entry ? "已撤销一步" : "已撤到底：原图未改");
        if (res.entry) onDone(res.entry);
      } else {
        const res = await api<OpsRedoResult>("/ops", { method: "POST", body: JSON.stringify({ assetId: entryId, redo: true }) });
        toast("已重做一步");
        onDone(res.entry);
      }
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h3>原子编辑</h3>
      <div className="row">
        <label className="f">
          操作
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        {(kind === "resize" || kind === "crop" || kind === "remove") && (
          <>
            <label className="f">
              宽
              <input type="number" value={w} onChange={(e) => setW(Number(e.target.value))} />
            </label>
            <label className="f">
              高
              <input type="number" value={h} onChange={(e) => setH(Number(e.target.value))} />
            </label>
          </>
        )}
        {(kind === "crop" || kind === "remove" || kind === "text") && (
          <>
            <label className="f">
              x
              <input type="number" value={x} onChange={(e) => setX(Number(e.target.value))} />
            </label>
            <label className="f">
              y
              <input type="number" value={y} onChange={(e) => setY(Number(e.target.value))} />
            </label>
          </>
        )}
        {kind === "grade" && (
          <>
            <label className="f">
              亮度
              <input type="number" step={0.05} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} />
            </label>
            <label className="f">
              饱和
              <input type="number" step={0.05} value={saturation} onChange={(e) => setSaturation(Number(e.target.value))} />
            </label>
          </>
        )}
        {kind === "text" && (
          <label className="f" style={{ maxWidth: 220 }}>
            文案
            <input value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        )}
      </div>

      <div className="row" style={{ marginTop: 10 }}>
        <button onClick={addOp}>加入队列</button>
        <button className="primary" onClick={() => void runOps()} disabled={!queue.length || busy}>
          执行编辑
        </button>
        <button onClick={() => void undoRedo("undo")} disabled={busy}>
          撤销
        </button>
        <button onClick={() => void undoRedo("redo")} disabled={busy}>
          重做
        </button>
        <button className="ghost" onClick={() => setQueue([])} disabled={!queue.length}>
          清空
        </button>
      </div>

      <div className="list" style={{ marginTop: 10 }}>
        {queue.length === 0 ? (
          <span className="hint">队列为空；撤销 / 重做对已执行的编辑仍然可用。</span>
        ) : (
          queue.map((op, i) => (
            <div className="item" key={i}>
              <span className="chip">{i + 1}</span>
              <div className="grow hint" style={{ fontFamily: "var(--mono)", fontSize: 11.5 }}>
                {JSON.stringify(op)}
              </div>
              <button
                className="ghost"
                onClick={() => setQueue((q) => q.filter((_, j) => j !== i))}
                aria-label="移除"
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>
      {toastView}
    </div>
  );
}
