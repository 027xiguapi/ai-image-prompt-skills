"use client";

import { useEffect, useState } from "react";
import type { Editor } from "@ydesign/core";
import { Download, FolderPlus, Type as TypeIcon } from "lucide-react";
import type { GalleryEntry } from "@/lib/types";
import { localAssetUrl } from "@/lib/api";
import { buildDesignDoc, downloadBlob, downloadText, exportBlob, exportSvg, saveBlobToGallery, addWatermark } from "../engine";
import type { DesignFormat } from "../engine";
import { exportDelivery } from "../export/deliver";

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="dse-modalback" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`dse-modal${wide ? " wide" : ""}`}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="dse-modal-x" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function ExportDialog({
  editor,
  name,
  t,
  onClose,
  onSaved,
  notify,
}: {
  editor: Editor;
  name: string;
  t: (key: string) => string;
  onClose: () => void;
  onSaved: (entry: GalleryEntry) => void;
  notify: (msg: string, error?: boolean) => void;
}) {
  const [format, setFormat] = useState<DesignFormat>("png");
  const [scale, setScale] = useState(1);
  const [quality, setQuality] = useState(0.92);
  const [busy, setBusy] = useState(false);
  const [delivering, setDelivering] = useState(false);

  async function run(action: "download" | "gallery") {
    setBusy(true);
    try {
      const blob = await exportBlob(editor, { format, scale, quality });
      if (action === "download") {
        downloadBlob(blob, `${name || "design"}-${scale}x.${format === "jpeg" ? "jpg" : format}`);
        notify("已开始下载");
      } else {
        const doc = buildDesignDoc(editor, name);
        const entry = await saveBlobToGallery(blob, { note: `${name || "设计稿"} · ${format.toUpperCase()}`, width: doc.width, height: doc.height });
        onSaved(entry);
        notify(entry.oss?.status === "ok" ? `已保存到画廊并同步七牛：${entry.id}` : `已保存到画廊：${entry.id}`);
        onClose();
      }
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  function exportJson() {
    try {
      const doc = buildDesignDoc(editor, name);
      downloadText(JSON.stringify(doc, null, 2), `${name || "design"}.mfdesign.json`);
      notify("JSON 已下载");
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  function exportSvgFile() {
    try {
      const svg = exportSvg(editor);
      downloadText(svg, `${name || "design"}.svg`, "image/svg+xml");
      notify("SVG 已下载");
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function runDelivery() {
    setDelivering(true);
    try {
      const res = await exportDelivery(editor, name || "未命名设计");
      const failed = res.manifest.checks.filter((c) => c.result === "fail");
      if (failed.length) {
        notify(`交付校验失败：${failed.map((c) => c.kind).join("、")}`, true);
        return;
      }
      const blob = await fetch(localAssetUrl(res.entry.id)).then((r) => {
        if (!r.ok) throw new Error(`下载交付包失败：HTTP ${r.status}`);
        return r.blob();
      });
      downloadBlob(blob, `${res.manifest.package.baseName}.zip`);
      notify(`交付包已生成并下载：${res.manifest.package.baseName}`);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setDelivering(false);
    }
  }

  return (
    <Modal title={t("导出")} onClose={onClose}>
      <div className="dse-form">
        <label>
          <span>{t("格式")}</span>
          <select value={format} onChange={(e) => setFormat(e.target.value as DesignFormat)}>
            <option value="png">PNG</option>
            <option value="jpeg">JPEG</option>
            <option value="webp">WebP</option>
          </select>
        </label>
        <label>
          <span>倍率</span>
          <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
            <option value={3}>3×</option>
          </select>
        </label>
        {format !== "png" && (
          <label>
            <span>质量 {Math.round(quality * 100)}%</span>
            <input type="range" min={0.5} max={1} step={0.02} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
          </label>
        )}
      </div>
      <div className="dse-modal-acts">
        <button type="button" className="primary" disabled={busy} onClick={() => void run("download")}>
          <Download size={15} /> {t("下载文件")}
        </button>
        <button type="button" disabled={busy} onClick={() => void run("gallery")}>
          <FolderPlus size={15} /> {t("保存到画廊")}
        </button>
        <button type="button" onClick={exportSvgFile}>
          导出 SVG
        </button>
        <button type="button" onClick={exportJson}>
          导出 JSON
        </button>
        <button type="button" className="primary" disabled={delivering || busy} onClick={() => void runDelivery()}>
          <FolderPlus size={15} /> {delivering ? "生成交付包…" : "交付包 PSD + SVG"}
        </button>
      </div>
    </Modal>
  );
}

export function WatermarkDialog({
  editor,
  t,
  onClose,
  notify,
}: {
  editor: Editor;
  t: (key: string) => string;
  onClose: () => void;
  notify: (msg: string, error?: boolean) => void;
}) {
  const [text, setText] = useState("奶茶圈");
  const [opacity, setOpacity] = useState(0.16);
  const [fontSize, setFontSize] = useState(40);
  const [tiled, setTiled] = useState(false);

  return (
    <Modal title={t("水印")} onClose={onClose}>
      <div className="dse-form">
        <label>
          <span>{t("文字")}</span>
          <input value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label>
          <span>不透明度 {Math.round(opacity * 100)}%</span>
          <input type="range" min={0.04} max={0.6} step={0.02} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
        </label>
        <label>
          <span>字号 {fontSize}px</span>
          <input type="range" min={16} max={120} step={2} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
        </label>
        <label className="row">
          <input type="checkbox" checked={tiled} onChange={(e) => setTiled(e.target.checked)} />
          <span>{t("平铺")}</span>
        </label>
      </div>
      <div className="dse-modal-acts">
        <button
          type="button"
          className="primary"
          onClick={() => {
            try {
              addWatermark(editor, text, { opacity, fontSize, tiled });
              notify("水印已添加");
              onClose();
            } catch (e) {
              notify((e as Error).message, true);
            }
          }}
        >
          {t("添加")}
        </button>
        <button type="button" onClick={onClose}>
          {t("取消")}
        </button>
      </div>
    </Modal>
  );
}

export function FontDialog({
  t,
  fonts,
  onAdd,
  onRemove,
  onClose,
  notify,
}: {
  t: (key: string) => string;
  fonts: { family: string; label: string; url?: string }[];
  onAdd: (family: string, url: string) => Promise<void>;
  onRemove: (family: string) => void;
  onClose: () => void;
  notify: (msg: string, error?: boolean) => void;
}) {
  const [family, setFamily] = useState("");
  const [url, setUrl] = useState("");

  async function add() {
    if (!family.trim() || !url.trim()) {
      notify("字体名称和 URL 都要填", true);
      return;
    }
    try {
      await onAdd(family.trim(), url.trim());
      setFamily("");
      setUrl("");
      notify("字体已加载");
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  return (
    <Modal title="自定义字体" onClose={onClose} wide>
      <div className="dse-form">
        <label>
          <span>字体名称</span>
          <input value={family} onChange={(e) => setFamily(e.target.value)} placeholder="例如：思源黑体" />
        </label>
        <label>
          <span>字体文件 URL（ttf / otf / woff2）</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/font.woff2" />
        </label>
        <div className="dse-row">
          <button type="button" className="primary" onClick={() => void add()}>
            <TypeIcon size={14} /> 加载字体
          </button>
          <label className="dse-filebtn">
            从本地选择
            <input
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, "") || "自定义字体";
                const objectUrl = URL.createObjectURL(file);
                try {
                  await onAdd(name, objectUrl);
                  notify(`字体已加载（本次会话有效）：${name}`);
                } catch (err) {
                  notify((err as Error).message, true);
                }
              }}
            />
          </label>
        </div>
      </div>
      <div className="dse-fontlist">
        {fonts.map((f) => (
          <div key={f.family} className="dse-fontrow">
            <span style={{ fontFamily: f.family }}>{f.label}</span>
            {f.url ? (
              <button type="button" className="dse-linkbtn" onClick={() => onRemove(f.family)}>
                移除
              </button>
            ) : (
              <em>内置</em>
            )}
          </div>
        ))}
      </div>
      <div className="dse-modal-acts">
        <button type="button" onClick={onClose}>
          {t("关闭")}
        </button>
      </div>
    </Modal>
  );
}

export function PromptDialog({
  state,
  onClose,
}: {
  state: { title: string; value: string; resolve: (v: string | null) => void } | null;
  onClose: () => void;
}) {
  const [value, setValue] = useState(state?.value ?? "");
  useEffect(() => setValue(state?.value ?? ""), [state]);
  if (!state) return null;
  const done = (v: string | null) => {
    state.resolve(v);
    onClose();
  };
  return (
    <Modal title={state.title} onClose={() => done(null)}>
      <div className="dse-form">
        <label>
          <span>内容</span>
          <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && done(value)} />
        </label>
      </div>
      <div className="dse-modal-acts">
        <button type="button" className="primary" onClick={() => done(value)}>
          {tSafe("确定")}
        </button>
        <button type="button" onClick={() => done(null)}>
          {tSafe("取消")}
        </button>
      </div>
    </Modal>
  );
}

function tSafe(key: string) {
  return key;
}
