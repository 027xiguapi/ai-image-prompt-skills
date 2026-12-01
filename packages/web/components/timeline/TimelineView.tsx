"use client";

import { useEffect, useState } from "react";
import { api, fmtBytes } from "@/lib/api";
import { canvasToTimeline } from "@/lib/convert";
import type { CanvasDoc, GalleryDoc, GalleryEntry, Timeline, TimelinePlan, TimelineShot } from "@/lib/types";
import { useToast } from "@/components/Toast";

const SHOT_COLORS = ["#a13a2b", "#7d2b1f", "#b26a00", "#5a4636", "#8c6b4f"];

const emptyTimeline = (fps = 24): Timeline => ({
  version: 1,
  id: `tl-${Date.now().toString(36)}`,
  fps,
  shots: [],
});

export function TimelineView() {
  const { toast, toastView } = useToast();
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [fps, setFps] = useState(24);
  const [plan, setPlan] = useState<TimelinePlan | null>(null);
  const [canvases, setCanvases] = useState<GalleryEntry[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("mf:timeline");
      if (raw) {
        const parsed = JSON.parse(raw) as Timeline;
        setTimeline(parsed);
        setFps(parsed.fps);
      }
    } catch {
      /* 忽略坏数据 */
    }
    api<GalleryDoc>("/gallery?kind=canvas&limit=20")
      .then((res) => setCanvases(res.entries || []))
      .catch(() => setCanvases([]));
  }, []);

  function update(patch: Partial<TimelineShot>, i: number) {
    setTimeline((prev) => (prev ? { ...prev, shots: prev.shots.map((s, j) => (j === i ? { ...s, ...patch } : s)) } : prev));
  }

  function addShot() {
    setTimeline((prev) => {
      const tl = prev ?? emptyTimeline(fps);
      const last = tl.shots[tl.shots.length - 1];
      return {
        ...tl,
        shots: [
          ...tl.shots,
          {
            id: `shot-${tl.shots.length + 1}`,
            startSec: last ? last.startSec + last.durationSec : 0,
            durationSec: 2,
            actionId: "VA-002",
            target: "seedance",
          },
        ],
      };
    });
  }

  function delShot(i: number) {
    setTimeline((prev) => (prev ? { ...prev, shots: prev.shots.filter((_, j) => j !== i) } : prev));
  }

  async function loadCanvas(id: string) {
    try {
      const res = await fetch(`/api/asset?id=${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(`载入画布失败：HTTP ${res.status}`);
      const doc = (await res.json()) as CanvasDoc;
      const tl = canvasToTimeline(doc);
      setTimeline(tl);
      setFps(tl.fps);
      setPlan(null);
      toast(`已从画布载入 ${tl.shots.length} 个镜头`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  async function compile() {
    if (!timeline) {
      toast("没有时间轴", true);
      return;
    }
    setBusy(true);
    try {
      const tl = { ...timeline, fps };
      const res = await api<TimelinePlan>("/timeline", { method: "POST", body: JSON.stringify({ timeline: tl }) });
      setTimeline(tl);
      setPlan(res);
      const issues = (res.issues || []).concat(res.capabilityIssues || []);
      toast(res.ok ? `编译通过：${res.totalFrames} 帧` : `编译有问题：${issues.filter((i) => i.level === "error").length} 个 error`, !res.ok);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  const issues = plan ? (plan.issues || []).concat(plan.capabilityIssues || []) : [];

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>时间轴</h1>
          <p className="desc">镜头按起始秒 + 时长铺开，编译成绝对帧号，重叠报 error、空隙报 warn。</p>
        </div>
        <span className="spacer" />
        {plan && (
          <span className="hint">
            {plan.ok ? "通过" : "有问题"} · {plan.durationSec}s / {plan.totalFrames} 帧 @ {plan.fps}fps
          </span>
        )}
      </div>

      <div className="panel" style={{ marginTop: 16 }}>
        <div className="row">
          <label className="f">
            fps
            <input type="number" value={fps} onChange={(e) => setFps(Number(e.target.value))} />
          </label>
          <label className="f">
            从画布载入
            <select value="" onChange={(e) => e.target.value && void loadCanvas(e.target.value)}>
              <option value="">
                {canvases.length ? `选择画布（${canvases.length} 条）` : "还没有保存过画布"}
              </option>
              {canvases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.note || c.id} · {fmtBytes(c.bytes)}
                </option>
              ))}
            </select>
          </label>
          <button onClick={addShot}>加镜头</button>
          <button className="primary" onClick={() => void compile()} disabled={!timeline || busy}>
            {busy ? "编译中…" : "编译帧计划"}
          </button>
          {timeline && (
            <button className="ghost" onClick={() => { setTimeline(null); setPlan(null); }}>
              清空时间轴
            </button>
          )}
        </div>

        <div className="list" style={{ marginTop: 12, maxHeight: 360 }}>
          {!timeline || timeline.shots.length === 0 ? (
            <span className="hint">还没有镜头：可以从画布生成（画布页点「生成时间轴」），或点「加镜头」从零加。</span>
          ) : (
            timeline.shots.map((shot, i) => (
              <div className="item" key={`${shot.id}-${i}`}>
                <input value={shot.id} onChange={(e) => update({ id: e.target.value }, i)} style={{ width: 92 }} />
                <input
                  type="number"
                  step={0.5}
                  value={shot.startSec}
                  onChange={(e) => update({ startSec: Number(e.target.value) }, i)}
                  style={{ width: 78 }}
                />
                <input
                  type="number"
                  step={0.5}
                  value={shot.durationSec}
                  onChange={(e) => update({ durationSec: Number(e.target.value) }, i)}
                  style={{ width: 78 }}
                />
                <input value={shot.actionId} onChange={(e) => update({ actionId: e.target.value }, i)} style={{ width: 92 }} />
                <input
                  value={shot.target || ""}
                  placeholder="target"
                  onChange={(e) => update({ target: e.target.value }, i)}
                  style={{ width: 104 }}
                />
                <span className="hint grow">{shot.firstFrame || "-"}</span>
                <button className="ghost" onClick={() => delShot(i)} aria-label="删除镜头">
                  ×
                </button>
              </div>
            ))
          )}
        </div>

        {plan && (
          <>
            <div className="frames" style={{ marginTop: 14 }}>
              {(plan.frames || []).map((f, i) => {
                const pct = plan.totalFrames ? (f.frameCount / plan.totalFrames) * 100 : 0;
                return (
                  <div key={f.shotId + i} style={{ width: `${pct}%`, background: SHOT_COLORS[i % SHOT_COLORS.length] }}>
                    {f.shotId} {f.fromFrame}-{f.toFrame}
                  </div>
                );
              })}
            </div>
            <div className="list" style={{ marginTop: 10 }}>
              {(plan.frames || []).length === 0 ? (
                <span className="hint">没有可编译的帧</span>
              ) : (
                plan.frames.map((f, i) => (
                  <div className="item" key={f.shotId + i}>
                    <span className="chip">
                      {f.fromFrame}→{f.toFrame}
                    </span>
                    <div className="grow">
                      {f.actionId} · {f.target || "-"} · {f.frameCount} 帧
                    </div>
                  </div>
                ))
              )}
            </div>
            {issues.length > 0 && (
              <div className="err" style={{ marginTop: 10, fontSize: 12 }}>
                {issues.map((i, k) => (
                  <div key={`${i.code}-${k}`}>
                    [{i.level}] {i.code} {i.message}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {toastView}
    </section>
  );
}
