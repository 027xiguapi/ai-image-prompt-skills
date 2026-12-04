"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, ImageIcon, Lightbulb, Sparkles, Upload } from "lucide-react";
import { api, assetUrl, fmtBytes, isImageEntry, localAssetUrl } from "@/lib/api";
import type { GalleryDoc, GalleryEntry } from "@/lib/types";
import {
  LIGHTING_GROUPS,
  LIGHTING_PRESETS,
  buildRelightPrompt,
  presetById,
  presetsInGroup,
} from "@/lib/lighting";
import { useToast } from "@/components/Toast";
import { RelightShowcase } from "./RelightShowcase";
import { LightingCarousel } from "./LightingCarousel";
import { DirectorWall } from "./DirectorWall";

type RunMode = "auto" | "model" | "local";

type RelightResponse = {
  ok?: boolean;
  mode?: "model" | "local";
  executorId?: string;
  galleryId?: string;
  prompt?: string;
  warning?: string;
  error?: string;
};

const MAX_UPLOAD = 16 * 1024 * 1024;

/** 换光工作台（上传 / 选图 / 参数 / 生成）暂时收起，只留灯箱展示；改回 true 即可恢复 */
const SHOW_WORKBENCH = false;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function RelightView() {
  const { toast, toastView } = useToast();
  const [entry, setEntry] = useState<GalleryEntry | null>(null);
  const [images, setImages] = useState<GalleryEntry[]>([]);
  const [presetId, setPresetId] = useState("rembrandt");
  const [intensity, setIntensity] = useState(60);
  const [warmth, setWarmth] = useState(8);
  const [mode, setMode] = useState<RunMode>("auto");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<RelightResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const preset = useMemo(() => presetById(presetId) ?? LIGHTING_PRESETS[0], [presetId]);
  const prompt = useMemo(
    () => buildRelightPrompt(preset, { intensity, warmth, note }),
    [preset, intensity, warmth, note],
  );

  const refreshGallery = useCallback(async () => {
    try {
      const data = await api<GalleryDoc>("/gallery?limit=120&media=image");
      setImages((data.entries || []).filter((e) => isImageEntry(e)));
    } catch (e) {
      toast(`画廊加载失败：${(e as Error).message}`, true);
    }
  }, [toast]);

  useEffect(() => {
    void refreshGallery();
  }, [refreshGallery]);

  const choosePreset = (id: string) => {
    const next = presetById(id);
    if (!next) return;
    setPresetId(id);
    setIntensity(next.defaultIntensity);
    setWarmth(next.defaultWarmth);
    setResult(null);
  };

  const upload = useCallback(
    async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        toast("请选择一张图片（png / jpg / webp）", true);
        return;
      }
      if (file.size > MAX_UPLOAD) {
        toast(`图片超过 ${fmtBytes(MAX_UPLOAD)}，先压缩一下`, true);
        return;
      }
      setUploading(true);
      try {
        const [b64, size] = await Promise.all([
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? "").split(",")[1] || "");
            reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
            reader.readAsDataURL(file);
          }),
          createImageBitmap(file)
            .then((bmp) => {
              const size = { width: bmp.width, height: bmp.height };
              bmp.close();
              return size;
            })
            .catch(() => ({ width: 0, height: 0 })),
        ]);
        if (!b64) throw new Error("读取文件失败");
        const res = await api<{ entry: GalleryEntry }>("/gallery", {
          method: "POST",
          body: JSON.stringify({
            b64,
            mime: file.type || "image/png",
            media: "image",
            tags: ["relight-source"],
            note: file.name,
            width: size.width || undefined,
            height: size.height || undefined,
          }),
        });
        setEntry(res.entry);
        setResult(null);
        await refreshGallery();
        toast(`已上传 ${file.name}`);
      } catch (e) {
        toast((e as Error).message, true);
      } finally {
        setUploading(false);
      }
    },
    [refreshGallery, toast],
  );

  const pickFiles = () => fileRef.current?.click();

  async function run() {
    if (!entry) return;
    setBusy(true);
    try {
      const res = await api<RelightResponse>("/relight", {
        method: "POST",
        body: JSON.stringify({ assetId: entry.id, presetId, intensity, warmth, mode, note }),
      });
      setResult(res);
      if (res.ok) {
        toast(
          res.mode === "model"
            ? `模型换光完成 ${res.galleryId ?? ""}`
            : `本机近似换光完成 ${res.galleryId ?? ""}`,
        );
        void refreshGallery();
      } else {
        toast(res.error || "换光失败", true);
      }
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  async function copyPrompt() {
    const ok = await copyText(prompt);
    setCopied(ok);
    toast(ok ? "提示词已复制" : "复制失败，手动选中复制", !ok);
    if (ok) setTimeout(() => setCopied(false), 1600);
  }

  async function download(target: { id: string; mime: string; note?: string }) {
    try {
      const res = await fetch(localAssetUrl(target.id));
      if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safe = (target.note || "relight").replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 48) || "relight";
      a.href = url;
      a.download = `${safe}-${target.id.slice(0, 8)}.png`;
      a.click();
      URL.revokeObjectURL(url);
      toast("已开始下载");
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept="image/*"
      style={{ display: "none" }}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length) void upload(files);
      }}
    />
  );

  const picker = (
    <>
      <div
        className={`dropzone${drag ? " drag" : ""}`}
        role="button"
        tabIndex={0}
        onClick={pickFiles}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") pickFiles();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const files = Array.from(e.dataTransfer.files ?? []);
          if (files.length) void upload(files);
        }}
      >
        <b>
          <Upload size={15} /> {uploading ? "上传中…" : "把图片拖到这里，或点击选择"}
        </b>
        <span>单张 ≤ {fmtBytes(MAX_UPLOAD)}；上传后直接把原图作为换光底图。</span>
      </div>
      {fileInput}
    </>
  );

  const enterTool = useCallback(() => {
    document.getElementById("relight-tool")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <>
      <RelightShowcase
        selectedId={presetId}
        onPick={choosePreset}
        onEnter={enterTool}
        workbench={SHOW_WORKBENCH}
      />
      <LightingCarousel />
      <DirectorWall />
      {SHOW_WORKBENCH && (
        <section className="page" id="relight-tool">
          <div className="page-head">
            <div>
              <h2 className="mt-0 mb-1 text-[26px] font-extrabold tracking-[-.4px] text-ink">
                换光工作台
              </h2>
              <p className="desc">
                保留人物身份、五官、姿态与构图，只重新安排光线。先选光型，再调反差与冷暖；没有配置图生图模型时，本机用方向、明暗和暗角近似。
              </p>
            </div>
            <span className="spacer" />
            {entry && (
              <button className="navpill" onClick={pickFiles} disabled={uploading}>
                {uploading ? "上传中…" : "换一张"}
              </button>
            )}
          </div>

          {!entry ? (
            <>
              {picker}
              <div className="panel" style={{ marginTop: 14 }}>
                <h3>从画廊选（{images.length}）</h3>
                {images.length === 0 ? (
                  <span className="hint">画廊里还没有图片，先上传一张。</span>
                ) : (
                  <div className="batchgrid">
                    {images.slice(0, 60).map((a) => (
                      <button
                        key={a.id}
                        className="batchcell"
                        onClick={() => {
                          setEntry(a);
                          setResult(null);
                        }}
                        title={a.note || a.id}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={assetUrl(a.id)} alt={a.note || a.id} loading="lazy" />
                        <span className="cap">{a.note || a.id}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {toastView}
            </>
          ) : (
            <>
              {result?.ok && result.galleryId && (
                <div className="panel compare-panel">
                  <div className="cmphead">
                    <h3>换光前后</h3>
                    <span className="hint">
                      {result.mode === "model" ? `模型 · ${result.executorId || "图生图"}` : "本机近似 · 方向 / 反差 / 冷暖"}
                      {result.mode === "model" ? " · 已扣 2 积分" : " · 不扣积分"}
                    </span>
                    <span className="spacer" />
                    <button onClick={() => setResult(null)}>收起</button>
                  </div>
                  <div className="cmp">
                    <figure>
                      <figcaption>原图</figcaption>
                      <div className="cmpimg">
                        <img src={assetUrl(entry.id)} alt="原图" />
                      </div>
                    </figure>
                    <figure>
                      <figcaption>换光结果 · {preset.name}</figcaption>
                      <div className="cmpimg">
                        <img src={assetUrl(result.galleryId)} alt="换光结果" />
                      </div>
                    </figure>
                  </div>
                  {result.warning && (
                    <p className="hint" style={{ marginTop: 8 }}>
                      {result.warning}
                    </p>
                  )}
                  <div className="row" style={{ marginTop: 10 }}>
                    <button
                      className="primary"
                      onClick={() => void download({ id: result.galleryId as string, mime: "image/png", note: preset.name })}
                    >
                      <Download size={14} /> 下载结果
                    </button>
                    <button onClick={() => void copyPrompt()}>
                      <Copy size={14} /> {copied ? "已复制" : "复制提示词"}
                    </button>
                  </div>
                </div>
              )}

              <div className="cols" style={{ marginTop: 16 }}>
                <div className="stack">
                  <div className="preview">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={assetUrl(entry.id)} alt={entry.note || entry.id} />
                  </div>
                  <div className="panel">
                    <h3>底图</h3>
                    <div className="kv">
                      <b>名称</b>
                      <span>{entry.note || entry.id}</span>
                      <b>尺寸</b>
                      <span>{entry.width && entry.height ? `${entry.width}×${entry.height}` : "—"}</span>
                      <b>大小</b>
                      <span>{fmtBytes(entry.bytes)}</span>
                      <b>格式</b>
                      <span>{entry.mime}</span>
                    </div>
                    <p className="hint" style={{ marginTop: 8 }}>
                      换光只改光线，不换脸、不换服装、不改构图；需要改背景请去创作台。
                    </p>
                  </div>
                </div>

                <div className="stack">
                  <div className="panel">
                    <h3>
                      <Lightbulb size={15} /> 选择光型
                    </h3>
                    {LIGHTING_GROUPS.map((group) => (
                      <div key={group.id} style={{ marginTop: 10 }}>
                        <div className="row" style={{ justifyContent: "space-between" }}>
                          <b style={{ fontSize: 13 }}>{group.title}</b>
                          <span className="hint">{group.note}</span>
                        </div>
                        <div className="relight-grid">
                          {presetsInGroup(group.id).map((p) => (
                            <button
                              key={p.id}
                              className={`relight-preset${p.id === presetId ? " on" : ""}`}
                              onClick={() => choosePreset(p.id)}
                              title={p.prompt}
                            >
                              <b>{p.name}</b>
                              <small>{p.cue}</small>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="panel">
                    <h3>
                      <Sparkles size={15} /> 光线参数
                    </h3>
                    <div className="row">
                      <label className="f" style={{ flex: 1 }}>
                        强度 {intensity}
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={intensity}
                          onChange={(e) => {
                            setIntensity(Number(e.target.value));
                            setResult(null);
                          }}
                        />
                      </label>
                    </div>
                    <div className="row">
                      <label className="f" style={{ flex: 1 }}>
                        冷暖 {warmth > 0 ? `暖 +${warmth}` : warmth < 0 ? `冷 ${warmth}` : "中性"}
                        <input
                          type="range"
                          min={-100}
                          max={100}
                          value={warmth}
                          onChange={(e) => {
                            setWarmth(Number(e.target.value));
                            setResult(null);
                          }}
                        />
                      </label>
                    </div>
                    <div className="row" style={{ marginTop: 8 }}>
                      <label className="f">
                        执行方式
                        <select value={mode} onChange={(e) => setMode(e.target.value as RunMode)}>
                          <option value="auto">自动：优先模型，没模型用本机近似</option>
                          <option value="model">只走图生图模型（未配置会报错）</option>
                          <option value="local">只用本机近似（免费）</option>
                        </select>
                      </label>
                    </div>
                    <div className="row" style={{ marginTop: 8 }}>
                      <label className="f" style={{ flex: 1 }}>
                        额外要求（可选）
                        <input
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="例如：保留窗户在画面右侧，不要加雾气"
                        />
                      </label>
                    </div>
                    <p className="hint" style={{ marginTop: 8 }}>
                      模型出图扣 2 积分；本机近似不扣积分。当前光型：{preset.name}（{preset.best}）。
                    </p>
                    <div className="row" style={{ marginTop: 10 }}>
                      <button className="primary" onClick={() => void run()} disabled={busy || uploading}>
                        {busy ? "换光中…" : "生成换光图"}
                      </button>
                      <button onClick={() => void copyPrompt()}>
                        <Copy size={14} /> {copied ? "已复制" : "只复制提示词"}
                      </button>
                    </div>
                  </div>

                  <div className="panel">
                    <h3>
                      <ImageIcon size={15} /> 可复制提示词
                    </h3>
                    <pre className="relight-prompt">{prompt}</pre>
                    <div className="row" style={{ marginTop: 8 }}>
                      <button onClick={() => void copyPrompt()}>
                        <Copy size={14} /> {copied ? "已复制" : "复制"}
                      </button>
                      <span className="hint">可直接贴到任何支持图生图的模型；编号与固定条款由服务端拼装。</span>
                    </div>
                  </div>

                  <div className="panel">
                    <h3>光型说明</h3>
                    <p className="hint" style={{ lineHeight: 1.7 }}>
                      <b style={{ color: "#2a2320" }}>{preset.name}</b>
                      （{preset.en}）：{preset.cue}。适合{preset.best}。
                    </p>
                    <p className="hint" style={{ marginTop: 6 }}>
                      想比较不同光线时，保持底图与构图不变，只换光型再生成一次；这才是单变量对比。
                    </p>
                    <p className="hint" style={{ marginTop: 6 }}>
                      需要更完整的布光知识库，见{" "}
                      <Link href="/tutorials" className="hint">
                        教程
                      </Link>{" "}
                      与技能包 <code>ai-lighting-director</code>。
                    </p>
                  </div>
                </div>
              </div>
              {fileInput}
              {toastView}
            </>
          )}
        </section>
      )}
    </>
  );
}
