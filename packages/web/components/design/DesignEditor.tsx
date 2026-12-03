"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Editor } from "@ydesign/core";
import type { FabricImage, FabricObject } from "fabric";
import {
  ChevronDown,
  Download,
  FileJson,
  FolderOpen,
  Globe2,
  LayoutTemplate,
  Magnet,
  Maximize2,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  Ruler,
  Save,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Waves,
} from "lucide-react";
import { api, localAssetUrl } from "@/lib/api";
import type { GalleryDoc, GalleryEntry } from "@/lib/types";
import { useToast } from "@/components/Toast";
import {
  DESIGN_CANVAS_ID,
  addImageFile,
  addImageFromUrl,
  addSvg,
  applyCroppedImage,
  artboardSize,
  clearCanvas,
  commit,
  createDesignEditor,
  exportBlob,
  fitArtboard,
  fileToDataUrl,
  fetchBlobWithProgress,
  getSelected,
  loadDesign,
  loadDesignDoc,
  replaceImage,
  saveBlobToGallery,
  saveDesign,
  setArtboard,
  setBackgroundColor,
  updateObjects,
  uploadDataUrl,
} from "./engine";
import type { DesignDoc } from "./engine";
import { allFonts, ensureFontLoaded, loadCustomFonts, saveCustomFonts } from "./fonts";
import type { FontOption } from "./fonts";
import { makeT } from "./i18n";
import type { Lang } from "./i18n";
import { getContextMenuItems, getShortcutItems, getToolbarItems, type PluginContext } from "./plugins";
import { importPsdFile, importPsdManifest, loadPsdManifest } from "./importPsd";
import { LeftPanel } from "./ui/LeftPanel";
import type { LeftSection, SavedDesign } from "./ui/LeftPanel";
import { applyStarterTemplate } from "./templates";
import type { StarterTemplate } from "./templates";
import { Inspector } from "./ui/Inspector";
import { CropDialog } from "./ui/CropDialog";
import { ExportDialog, FontDialog, PromptDialog, WatermarkDialog } from "./ui/Dialogs";

export function DesignEditor({ initialAsset, initialDesign, demo }: { initialAsset?: string | null; initialDesign?: string | null; demo?: string | null }) {
  const router = useRouter();
  const { toast, toastView } = useToast();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const pickerRef = useRef<HTMLInputElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const replaceRef = useRef<HTMLInputElement | null>(null);
  const pickResolve = useRef<((file: File | null) => void) | null>(null);

  const [editor, setEditor] = useState<Editor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState<Lang>("zh");
  const t = useMemo(() => makeT(lang), [lang]);
  const [name, setName] = useState("未命名设计");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const [selection, setSelection] = useState<FabricObject[]>([]);
  const [objects, setObjects] = useState<FabricObject[]>([]);
  const [zoom, setZoom] = useState(1);
  const [hasUndo, setHasUndo] = useState(false);
  const [hasRedo, setHasRedo] = useState(false);
  const [rulers, setRulers] = useState(true);
  const [guides, setGuides] = useState(true);
  const [background, setBackground] = useState("#ffffff");
  const [section, setSection] = useState<LeftSection>("templates");
  const [designs, setDesigns] = useState<SavedDesign[]>([]);
  const [assets, setAssets] = useState<GalleryEntry[]>([]);
  const [customFonts, setCustomFonts] = useState<FontOption[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [watermarkOpen, setWatermarkOpen] = useState(false);
  const [fontOpen, setFontOpen] = useState(false);
  const [fileMenu, setFileMenu] = useState(false);
  const [insertMenu, setInsertMenu] = useState(false);
  const [context, setContext] = useState<{ x: number; y: number } | null>(null);
  /** 移动端：左侧素材面板与右侧属性面板做成可切换的底部抽屉 */
  const [mobilePane, setMobilePane] = useState<"none" | "left" | "right">("none");
  const [cropImg, setCropImg] = useState<FabricImage | null>(null);
  const [promptState, setPromptState] = useState<{ title: string; value: string; resolve: (v: string | null) => void } | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const refreshDesigns = useCallback(async () => {
    try {
      const res = await api<GalleryDoc>("/gallery?kind=design&limit=40");
      setDesigns(
        (res.entries || []).map((entry) => {
          let label = entry.note || entry.id;
          let width = entry.width;
          let height = entry.height;
          let thumbnail: string | undefined;
          if (entry.text) {
            try {
              const doc = JSON.parse(entry.text) as DesignDoc;
              label = doc.name || label;
              width = doc.width ?? width;
              height = doc.height ?? height;
              thumbnail = doc.thumbnail;
            } catch {
              /* 忽略损坏的设计稿 */
            }
          }
          return { entry, name: label, width, height, thumbnail };
        }),
      );
    } catch {
      setDesigns([]);
    }
  }, []);

  const refreshAssets = useCallback(async () => {
    try {
      const res = await api<GalleryDoc>("/gallery?limit=80&media=image");
      setAssets((res.entries || []).filter((e) => e.kind === "asset" && e.mime.startsWith("image/")));
    } catch {
      setAssets([]);
    }
  }, []);

  useEffect(() => {
    void refreshDesigns();
    void refreshAssets();
  }, [refreshDesigns, refreshAssets]);

  useEffect(() => {
    const list = loadCustomFonts();
    setCustomFonts(list);
    for (const font of list) void ensureFontLoaded(font).catch(() => undefined);
  }, []);

  // 挂载 / 切换初始文档
  useEffect(() => {
    let dead = false;
    let ed: Editor | null = null;
    const container = containerRef.current;
    if (!container) return;

    setLoading(true);
    setError(null);

    (async () => {
      let width = 1080;
      let height = 1080;
      let bg = "#ffffff";
      let title = "未命名设计";
      let assetEntry: GalleryEntry | undefined;
      let designDoc: DesignDoc | undefined;

      if (initialDesign) {
        designDoc = await loadDesign(initialDesign);
        width = designDoc.width || width;
        height = designDoc.height || height;
        bg = designDoc.background || bg;
        title = designDoc.name || title;
      } else if (initialAsset) {
        const res = await api<{ entry: GalleryEntry }>(`/gallery?id=${encodeURIComponent(initialAsset)}`);
        assetEntry = res.entry;
        width = assetEntry.width || width;
        height = assetEntry.height || height;
        title = assetEntry.note || title;
      }
      if (dead) return;

      container.innerHTML = "";
      const canvasId = `${DESIGN_CANVAS_ID}-${Math.random().toString(36).slice(2, 8)}`;
      const canvasEl = document.createElement("canvas");
      canvasEl.id = canvasId;
      container.appendChild(canvasEl);

      ed = createDesignEditor({
        id: canvasId,
        container,
        width,
        height,
        background: bg,
        viewportWidth: container.clientWidth,
        viewportHeight: container.clientHeight,
      });
      const localEd = ed;
      editorRef.current = ed;

      if (dead) {
        localEd.destroy();
        return;
      }

      if (designDoc) {
        await loadDesignDoc(localEd, designDoc);
        bg = designDoc.background || bg;
        title = designDoc.name || title;
      } else if (assetEntry) {
        const full = Boolean(assetEntry.width && assetEntry.height);
        const img = await addImageFromUrl(localEd, localAssetUrl(assetEntry.id), assetEntry.note || "图片", full ? { fullBleed: true } : undefined);
        if (!full) {
          localEd.workareaHandler.setSize({ width: img.width, height: img.height });
          img.set({ left: 0, top: 0, scaleX: 1, scaleY: 1 });
          img.setCoords();
        }
        localEd.historyHandler.init();
      }
      fitArtboard(localEd);
      localEd.historyHandler.init();

      if (demo === "food") {
        try {
          setBusyMsg("载入示例 PSD…");
          // 优先用预烘焙的 manifest：176 层直接落位，不下载 107MB、不污染图库
          const manifest = await loadPsdManifest("/psd/food");
          if (manifest) {
            await importPsdManifest(localEd, manifest, setBusyMsg);
          } else {
            const blob = await fetchBlobWithProgress("/psd/food.psd", (got, total) => {
              const mb = got / 1048576;
              const all = total / 1048576;
              setBusyMsg(`下载示例 PSD ${mb.toFixed(0)}/${all.toFixed(0)}MB · ${Math.round((got / total) * 100)}%`);
            });
            const file = new File([blob], "food.psd", { type: "image/vnd.adobe.photoshop" });
            await importPsdFile(localEd, file, setBusyMsg);
          }
          title = "餐饮菜单 · food.psd";
          bg = "#ffffff";
          fitArtboard(localEd);
          localEd.historyHandler.init();
          notify("示例 PSD 已载入：所有图层都能拖动、缩放、加滤镜");
        } catch (e) {
          notify((e as Error).message || "示例 PSD 加载失败", true);
        } finally {
          setBusyMsg(null);
        }
      }

      if (demo === "psd") {
        try {
          setBusyMsg("载入示例 PSD…");
          const response = await fetch("/api/demo/psd");
          if (!response.ok) throw new Error(`示例 PSD 加载失败：HTTP ${response.status}`);
          const blob = await response.blob();
          const file = new File([blob], "milktea-demo.psd", { type: "image/vnd.adobe.photoshop" });
          await importPsdFile(localEd, file, setBusyMsg);
          title = "PSD 分层演示";
          bg = "#f5f0e8";
          fitArtboard(localEd);
          localEd.historyHandler.init();
          notify("示例 PSD 已载入：可以改图层，再点「导出 → 交付包 PSD + SVG」");
        } catch (e) {
          notify((e as Error).message || "示例 PSD 加载失败", true);
        } finally {
          setBusyMsg(null);
        }
      }

      if (dead) {
        localEd.destroy();
        return;
      }

      setName(title);
      setBackground(bg);
      setRulers(localEd.rulerHandler.isEnabled);
      setGuides(true);

      const canvas = localEd.customCanvas.canvas;
      const sync = () => {
        if (dead) return;
        setSelection(canvas.getActiveObjects().filter((o: FabricObject) => o.id !== "workarea"));
        setObjects(canvas.getObjects().filter((o: FabricObject) => o.id !== "workarea"));
        setZoom(canvas.getZoom());
        const status = localEd.historyHandler.getStatus();
        setHasUndo(status.hasUndo);
        setHasRedo(status.hasRedo);
        setVersion((v) => v + 1);
      };

      const onRightClick = (opt: { e?: MouseEvent; button?: number }) => {
        const e = opt.e;
        const isRight = opt.button === 3 || e?.button === 3;
        if (!isRight || !e) {
          setContext(null);
          return;
        }
        e.preventDefault();
        const target = canvas.findTarget(e as never) as FabricObject | undefined;
        if (target && target.id !== "workarea") {
          if (!canvas.getActiveObjects().includes(target)) canvas.setActiveObject(target);
          canvas.requestRenderAll();
        }
        setContext({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 340) });
        sync();
      };

      const onWheel = () => window.setTimeout(sync, 0);
      const onContextMenu = (e: Event) => e.preventDefault();

      canvas.on("selection:created", sync);
      canvas.on("selection:updated", sync);
      canvas.on("selection:cleared", sync);
      canvas.on("object:added", sync);
      canvas.on("object:removed", sync);
      canvas.on("object:modified", sync);
      canvas.on("mouse:wheel", onWheel);
      canvas.on("mouse:down", onRightClick as never);
      canvas.upperCanvasEl?.addEventListener("contextmenu", onContextMenu);
      localEd.on("history:changed", sync);
      localEd.on("workarea:changed", sync);

      cleanupRef.current = () => {
        canvas.off("selection:created", sync);
        canvas.off("selection:updated", sync);
        canvas.off("selection:cleared", sync);
        canvas.off("object:added", sync);
        canvas.off("object:removed", sync);
        canvas.off("object:modified", sync);
        canvas.off("mouse:wheel", onWheel);
        canvas.off("mouse:down", onRightClick as never);
        canvas.upperCanvasEl?.removeEventListener("contextmenu", onContextMenu);
        localEd.off("history:changed", sync);
        localEd.off("workarea:changed", sync);
      };

      setEditor(localEd);
      setLoading(false);
      sync();
    })().catch((e: Error) => {
      if (dead) return;
      setError(e.message || "设计编辑器初始化失败");
      setLoading(false);
    });

    return () => {
      dead = true;
      cleanupRef.current?.();
      cleanupRef.current = null;
      try {
        ed?.destroy();
      } catch {
        /* 容器已卸载 */
      }
      if (editorRef.current === ed) editorRef.current = null;
      const node = containerRef.current;
      if (node) node.innerHTML = "";
    };
  }, [initialAsset, initialDesign, demo]);

  const notify = useCallback(
    (message: string, isError?: boolean) => toast(message, isError),
    [toast],
  );

  const pickFile = useCallback(
    (accept: string) =>
      new Promise<File | null>((resolve) => {
        const input = pickerRef.current;
        if (!input) {
          resolve(null);
          return;
        }
        input.accept = accept;
        input.value = "";
        pickResolve.current = resolve;
        input.click();
      }),
    [],
  );

  const prompt = useCallback(
    (title: string, value = "") => new Promise<string | null>((resolve) => setPromptState({ title, value, resolve })),
    [],
  );

  const pluginCtx = useMemo<PluginContext | null>(
    () => (editor ? { editor, prompt, pickFile, notify } : null),
    [editor, prompt, pickFile, notify],
  );

  // 插件发出的窗口事件
  useEffect(() => {
    const onWatermark = () => setWatermarkOpen(true);
    const onFocusImage = () => {
      window.setTimeout(() => setVersion((v) => v + 1), 0);
    };
    window.addEventListener("mf:design:watermark", onWatermark);
    window.addEventListener("mf:design:focus-image", onFocusImage);
    return () => {
      window.removeEventListener("mf:design:watermark", onWatermark);
      window.removeEventListener("mf:design:focus-image", onFocusImage);
    };
  }, []);

  // 快捷键
  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      const canvas = editor.customCanvas.canvas;
      const active = canvas.getActiveObject() as (FabricObject & { isEditing?: boolean }) | null;
      if (active?.isEditing) return;

      if (e.key === "Escape") {
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        setContext(null);
        return;
      }

      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const dir = arrows[e.key];
      if (dir) {
        const sel = getSelected(editor);
        if (!sel.length) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        updateObjects(editor, (obj) => obj.set({ left: (obj.left ?? 0) + dir[0] * step, top: (obj.top ?? 0) + dir[1] * step }), true);
        bump();
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void persist();
        return;
      }
      if (mod && e.key.toLowerCase() === "e") {
        e.preventDefault();
        setExportOpen(true);
        return;
      }
      for (const shortcut of getShortcutItems()) {
        if (matchHotkey(e, shortcut.keys)) {
          e.preventDefault();
          pluginCtx && void shortcut.onSelect(pluginCtx);
          bump();
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, pluginCtx, bump]);

  const persist = useCallback(async () => {
    if (!editor || saving) return;
    setSaving(true);
    try {
      const entry = await saveDesign(editor, name);
      setSavedId(entry.id);
      window.history.replaceState(null, "", `/canvas?design=${encodeURIComponent(entry.id)}`);
      notify(`设计稿已保存：${entry.id}`);
      void refreshDesigns();
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  }, [editor, name, saving, notify, refreshDesigns]);

  async function openDesign(id: string) {
    if (!editor) return;
    setBusyMsg("加载设计稿…");
    try {
      const doc = await loadDesign(id);
      await loadDesignDoc(editor, doc);
      setName(doc.name || "未命名设计");
      setBackground(doc.background || "#ffffff");
      setSavedId(id);
      bump();
      notify(`已打开设计稿：${doc.name || id}`);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusyMsg(null);
    }
  }

  async function insertAsset(entry: GalleryEntry) {
    if (!editor) return;
    try {
      await addImageFromUrl(editor, localAssetUrl(entry.id), entry.note || "图片");
      bump();
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function handleUpload(file: File) {
    if (!editor) return;
    try {
      if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) {
        await addSvg(editor, await file.text(), file.name.replace(/\.svg$/i, ""));
      } else {
        await addImageFile(editor, file);
      }
      bump();
      notify("已插入");
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function handleImport(file: File) {
    if (!editor) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".psd") || lower.endsWith(".psb")) {
      await importPsd(file);
      return;
    }
    setBusyMsg("导入 JSON…");
    try {
      const raw = JSON.parse(await file.text()) as DesignDoc | { objects?: unknown[] };
      if ((raw as DesignDoc).scene) {
        const doc = raw as DesignDoc;
        await loadDesignDoc(editor, doc);
        setName(doc.name || name);
        setBackground(doc.background || background);
        notify("设计稿已导入");
      } else {
        await editor.sceneHandler.importFromJSON(raw as never);
        notify("画布 JSON 已导入");
      }
      bump();
    } catch (e) {
      notify((e as Error).message || "JSON 解析失败", true);
    } finally {
      setBusyMsg(null);
    }
  }

  async function importPsd(file: File) {
    if (!editor) return;
    setBusyMsg("解析 PSD…");
    try {
      const result = await importPsdFile(editor, file, setBusyMsg);
      bump();
      const extra = [
        result.skipped ? `${result.skipped} 个超出上限未导入` : "",
        result.blank ? `${result.blank} 个空图层已跳过` : "",
      ].filter(Boolean);
      notify(`PSD 导入完成：${result.layers} 个图层${extra.length ? `（${extra.join("，")}）` : ""}`);
    } catch (e) {
      notify((e as Error).message || "PSD 导入失败", true);
    } finally {
      setBusyMsg(null);
    }
  }

  async function loadDemoPsd() {
    if (!editor) return;
    setBusyMsg("载入示例 PSD…");
    try {
      const response = await fetch("/api/demo/psd");
      if (!response.ok) throw new Error(`示例 PSD 加载失败：HTTP ${response.status}`);
      const blob = await response.blob();
      const file = new File([blob], "milktea-demo.psd", { type: "image/vnd.adobe.photoshop" });
      const result = await importPsdFile(editor, file, setBusyMsg);
      setName("PSD 分层演示");
      setBackground("#f5f0e8");
      fitArtboard(editor);
      bump();
      notify(`示例 PSD 已载入（${result.layers} 层）。改完后点「导出 → 交付包 PSD + SVG」`);
    } catch (e) {
      notify((e as Error).message || "示例 PSD 加载失败", true);
    } finally {
      setBusyMsg(null);
    }
  }

  async function loadFoodDemo() {
    if (!editor) return;
    setBusyMsg("载入示例 PSD…");
    try {
      const manifest = await loadPsdManifest("/psd/food");
      if (!manifest) throw new Error("示例未烘焙：先执行 node scripts/bake-psd.mjs");
      const result = await importPsdManifest(editor, manifest, setBusyMsg);
      setName("餐饮菜单 · food.psd");
      setBackground("#ffffff");
      fitArtboard(editor);
      bump();
      notify(`示例 PSD 已载入（${result.layers} 层）`);
    } catch (e) {
      notify((e as Error).message || "示例 PSD 加载失败", true);
    } finally {
      setBusyMsg(null);
    }
  }

  async function handleReplace(file: File) {
    if (!editor) return;
    try {
      const up = await uploadDataUrl(await fileToDataUrl(file), file.name || "替换图片");
      await replaceImage(editor, up.url);
      bump();
      notify("图片已替换");
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function applyCrop(dataUrl: string) {
    if (!editor || !cropImg) return;
    try {
      await applyCroppedImage(editor, cropImg, dataUrl);
      setCropImg(null);
      bump();
      notify("裁剪已应用");
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function addFont(family: string, url: string) {
    const font: FontOption = { family, label: family, url };
    await ensureFontLoaded(font);
    const next = [...customFonts.filter((f) => f.family !== family), font];
    setCustomFonts(next);
    saveCustomFonts(next);
  }

  function removeFont(family: string) {
    const next = customFonts.filter((f) => f.family !== family);
    setCustomFonts(next);
    saveCustomFonts(next);
  }

  async function changeFont(family: string) {
    if (!editor) return;
    const font = allFonts(customFonts).find((f) => f.family === family);
    if (font?.url) {
      try {
        await ensureFontLoaded(font);
      } catch {
        notify("字体加载失败，已回退到系统字体", true);
      }
    }
    const { setTextStyle } = await import("./engine");
    setTextStyle(editor, { fontFamily: family });
    bump();
  }

  function newDesign() {
    if (!editor) return;
    clearCanvas(editor);
    setArtboard(editor, 1080, 1080);
    setBackgroundColor(editor, "#ffffff");
    setBackground("#ffffff");
    setName("未命名设计");
    setSavedId(null);
    editor.historyHandler.init();
    bump();
  }

  function useTemplate(tpl: StarterTemplate) {
    if (!editor) return;
    void applyStarterTemplate(editor, tpl);
    setName(tpl.name);
    setBackground(tpl.background);
    setSavedId(null);
    bump();
  }

  function clearAll() {
    if (!editor) return;
    if (!window.confirm("确定清空画布上的所有元素？")) return;
    clearCanvas(editor);
    bump();
  }

  function changeArtboard(width: number, height: number) {
    if (!editor) return;
    setArtboard(editor, width, height);
    bump();
  }

  function changeBackground(color: string) {
    if (!editor) return;
    setBackground(color);
    setBackgroundColor(editor, color);
    bump();
  }

  function toggleRulers() {
    if (!editor) return;
    editor.rulerHandler.toggle();
    setRulers(editor.rulerHandler.isEnabled);
  }

  function toggleGuides() {
    if (!editor) return;
    const next = !guides;
    if (next) editor.guidelinesHandler.enable();
    else editor.guidelinesHandler.disable();
    setGuides(next);
  }

  const size = editor ? artboardSize(editor) : { width: 0, height: 0, left: 0, top: 0 };
  const toolbarItems = getToolbarItems();
  const contextItems = context ? getContextMenuItems(selection) : [];
  const fonts = allFonts(customFonts).map((f) => ({ family: f.family, label: f.label }));

  return (
    <section
      className="dse"
      onClick={() => {
        setContext(null);
        setFileMenu(false);
        setInsertMenu(false);
      }}
    >
      <div className="dse-top">
        <div className="dse-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="dse-mark" src="/brand/logo.png" alt="奶茶圈" />
          <span className="dse-brandtext">
            <b>奶茶圈设计</b>
            <small>DESIGN STUDIO</small>
          </span>
        </div>

        <div className="dse-menubar">
          <div className="dse-menuwrap">
            <button
              type="button"
              className={`dse-menubtn${fileMenu ? " on" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setFileMenu((v) => !v);
                setInsertMenu(false);
              }}
            >
              文件 <ChevronDown size={12} />
            </button>
            {fileMenu && (
              <div className="dse-menu" onClick={(e) => e.stopPropagation()}>
                <button type="button" onClick={() => { setFileMenu(false); newDesign(); }}>新建画板</button>
                <button type="button" onClick={() => { setFileMenu(false); setSection("mine"); }}>打开设计稿</button>
                <button type="button" onClick={() => { setFileMenu(false); void persist(); }}>保存设计稿</button>
                <div className="dse-ctxsep" />
                <button type="button" onClick={() => { setFileMenu(false); importRef.current?.click(); }}>
                  <FileJson size={14} /> 导入 JSON / PSD
                </button>
                <button type="button" onClick={() => { setFileMenu(false); void loadDemoPsd(); }}>
                  <FileJson size={14} /> 载入 PSD 演示
                </button>
                <button type="button" onClick={() => { setFileMenu(false); void loadFoodDemo(); }}>
                  <FileJson size={14} /> 载入 food.psd 示例
                </button>
                <button type="button" onClick={() => { setFileMenu(false); setExportOpen(true); }}>
                  <Download size={14} /> 导出
                </button>
                <div className="dse-ctxsep" />
                <button type="button" onClick={() => { setFileMenu(false); setFontOpen(true); }}>
                  <SlidersHorizontal size={14} /> 自定义字体
                </button>
                <button type="button" onClick={() => { setFileMenu(false); router.push("/assets"); }}>
                  <FolderOpen size={14} /> 打开台账
                </button>
              </div>
            )}
          </div>

          <div className="dse-menuwrap">
            <button
              type="button"
              className={`dse-menubtn${insertMenu ? " on" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setInsertMenu((v) => !v);
                setFileMenu(false);
              }}
            >
              插入 <ChevronDown size={12} />
            </button>
            {insertMenu && (
              <div className="dse-menu wide" onClick={(e) => e.stopPropagation()}>
                {toolbarItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setInsertMenu(false);
                        if (pluginCtx) void item.onSelect(pluginCtx);
                        bump();
                      }}
                    >
                      {Icon ? <Icon size={14} /> : null} {t(item.label)}
                    </button>
                  );
                })}
                <div className="dse-ctxsep" />
                <button type="button" onClick={() => { setInsertMenu(false); importRef.current?.click(); }}>
                  导入 JSON / PSD
                </button>
              </div>
            )}
          </div>

          <button type="button" className={`dse-menubtn${section === "templates" ? " on" : ""}`} onClick={() => setSection("templates")}>
            <LayoutTemplate size={13} /> 模板库
          </button>
        </div>

        <input
          className="dse-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => (name.trim() ? undefined : setName("未命名设计"))}
          aria-label="设计稿名称"
        />
        {savedId && <span className="dse-savedid">#{savedId}</span>}

        <span className="dse-grow" />

        <div className="dse-mobiletools">
          <button
            type="button"
            className={`dse-mobilebtn${mobilePane === "left" ? " on" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              setMobilePane((p) => (p === "left" ? "none" : "left"));
            }}
            aria-label="素材与图层"
          >
            <PanelLeft size={14} /> 素材
          </button>
          <button
            type="button"
            className={`dse-mobilebtn${mobilePane === "right" ? " on" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              setMobilePane((p) => (p === "right" ? "none" : "right"));
            }}
            aria-label="属性"
          >
            <PanelRight size={14} /> 属性
          </button>
        </div>

        <div className="dse-hgroup">
          <button type="button" className="dse-iconbtn" title={t("撤销")} disabled={!hasUndo} onClick={() => { editor?.historyHandler.undo(); bump(); }}>
            <Undo2 size={16} />
          </button>
          <button type="button" className="dse-iconbtn" title={t("重做")} disabled={!hasRedo} onClick={() => { editor?.historyHandler.redo(); bump(); }}>
            <Redo2 size={16} />
          </button>
        </div>

        <div className="dse-hgroup dse-optgroup">
          <button type="button" className={`dse-iconbtn${rulers ? " on" : ""}`} title={t("标尺")} onClick={toggleRulers} disabled={!editor}>
            <Ruler size={15} />
          </button>
          <button type="button" className={`dse-iconbtn${guides ? " on" : ""}`} title={t("辅助线")} onClick={toggleGuides} disabled={!editor}>
            <Magnet size={15} />
          </button>
          <button type="button" className="dse-iconbtn" title="清空画布" onClick={clearAll} disabled={!editor}>
            <Trash2 size={15} />
          </button>
          <button type="button" className="dse-iconbtn" title={t("水印")} onClick={() => setWatermarkOpen(true)} disabled={!editor}>
            <Waves size={15} />
          </button>
        </div>

        <button type="button" className="dse-lang" onClick={() => setLang(lang === "zh" ? "en" : "zh")} title={t("语言")}>
          <Globe2 size={15} /> {lang === "zh" ? "中" : "EN"}
        </button>
        <button type="button" className="dse-btn" onClick={() => void persist()} disabled={!editor || saving}>
          <Save size={15} /> {saving ? t("保存中") : t("保存")}
        </button>
        <button type="button" className="dse-btn primary" onClick={() => setExportOpen(true)} disabled={!editor}>
          <Download size={15} /> {t("导出")}
        </button>
      </div>

      <div className="dse-body">
        {editor ? (
          <div className={`dse-drawer${mobilePane === "left" ? " open" : ""}`}>
            <LeftPanel
              editor={editor}
              section={section}
              onSection={setSection}
              t={t}
              designs={designs}
              assets={assets}
              objects={objects}
              selectedIds={selection.map((o) => String(o.id ?? ""))}
              version={version}
              onLoadDesign={(id) => void openDesign(id)}
              onInsertAsset={(entry) => void insertAsset(entry)}
              onUseTemplate={useTemplate}
              onUpload={(file) => void handleUpload(file)}
              onArtboard={changeArtboard}
              onSave={() => void persist()}
              onRefresh={bump}
            />
          </div>
        ) : (
          <div className="dse-rail dse-rail-skeleton" />
        )}

        <main className="dse-main">
          <div className="dse-canvas-host" ref={containerRef} />

          {loading && (
            <div className="dse-overlay">
              <span className="dse-spinner" />
              {t("正在加载编辑器")}
            </div>
          )}
          {error && (
            <div className="dse-overlay error">
              <p>{error}</p>
              <button type="button" onClick={() => router.push("/assets")}>
                返回台账
              </button>
            </div>
          )}
          {busyMsg && (
            <div className="dse-busy">
              <span className="dse-spinner" />
              {busyMsg}
            </div>
          )}

          <div className="dse-zoombar">
            <button type="button" title="缩小" onClick={() => { editor?.zoomHandler.zoomOut(); bump(); }}>
              <Minus size={15} />
            </button>
            <span className="dse-zoomval">{Math.round(zoom * 100)}%</span>
            <button type="button" title="放大" onClick={() => { editor?.zoomHandler.zoomIn(); bump(); }}>
              <Plus size={15} />
            </button>
            <span className="dse-zoomsep" />
            <button type="button" title="适应画板" onClick={() => { if (editor) fitArtboard(editor); bump(); }}>
              <Maximize2 size={15} />
            </button>
            <button type="button" title="100%" onClick={() => { editor?.zoomHandler.zoomToRatio(1); bump(); }}>
              1:1
            </button>
          </div>
          <div className="dse-canvasinfo">
            {Math.round(size.width)} × {Math.round(size.height)}
          </div>
        </main>

        <div className={`dse-drawer right${mobilePane === "right" ? " open" : ""}`}>
          <aside className="dse-right">
            {editor ? (
              <Inspector
                editor={editor}
                selection={selection}
                version={version}
                t={t}
                background={background}
                rulers={rulers}
                guides={guides}
                fonts={fonts}
                onFont={(family) => void changeFont(family)}
                onArtboard={changeArtboard}
                onCropImage={(img) => setCropImg(img)}
                onReplaceImage={() => replaceRef.current?.click()}
                onBackground={changeBackground}
                onToggleRulers={toggleRulers}
                onToggleGuides={toggleGuides}
                onRefresh={bump}
              />
            ) : (
              !loading && <div className="dse-empty">编辑器未初始化</div>
            )}
          </aside>
        </div>
      </div>

      {mobilePane !== "none" && (
        <div
          className="dse-scrim"
          onClick={(e) => {
            e.stopPropagation();
            setMobilePane("none");
          }}
        />
      )}

      {context && selection.length >= 0 && (
        <div
          className="dse-ctxmenu"
          style={{ left: context.x, top: context.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextItems.map((item) =>
            item.divider ? (
              <div key={item.id} className="dse-ctxsep" />
            ) : (
              <button
                key={item.id}
                type="button"
                className={item.danger ? "danger" : ""}
                onClick={() => {
                  setContext(null);
                  if (!pluginCtx) return;
                  void item.onSelect(pluginCtx);
                  bump();
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && <em>{item.shortcut}</em>}
              </button>
            ),
          )}
        </div>
      )}

      <input
        ref={pickerRef}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          e.target.value = "";
          pickResolve.current?.(file);
          pickResolve.current = null;
        }}
      />
      <input
        ref={importRef}
        type="file"
        accept=".json,.psd,.psb"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleImport(file);
        }}
      />
      <input
        ref={replaceRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleReplace(file);
        }}
      />

      {exportOpen && editor && (
        <ExportDialog editor={editor} name={name} t={t} onClose={() => setExportOpen(false)} onSaved={() => void refreshDesigns()} notify={notify} />
      )}
      {watermarkOpen && editor && (
        <WatermarkDialog editor={editor} t={t} onClose={() => setWatermarkOpen(false)} notify={notify} />
      )}
      {fontOpen && (
        <FontDialog
          t={t}
          fonts={allFonts(customFonts)}
          onAdd={addFont}
          onRemove={removeFont}
          onClose={() => setFontOpen(false)}
          notify={notify}
        />
      )}
      {cropImg && (
        <CropDialog img={cropImg} t={t} onClose={() => setCropImg(null)} onApply={(dataUrl) => void applyCrop(dataUrl)} />
      )}
      <PromptDialog state={promptState} onClose={() => setPromptState(null)} />
      {toastView}
    </section>
  );
}

function matchHotkey(e: KeyboardEvent, keys: string) {
  const parts = keys.toLowerCase().split("+");
  const key = parts[parts.length - 1];
  const needMod = parts.includes("mod");
  const needShift = parts.includes("shift");
  const needAlt = parts.includes("alt");
  const mod = e.ctrlKey || e.metaKey;
  if (needMod !== mod || needShift !== e.shiftKey || needAlt !== e.altKey) return false;
  return e.key.toLowerCase() === key;
}
