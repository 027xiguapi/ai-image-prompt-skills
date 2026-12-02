"use client";

import { useMemo, useRef, useState } from "react";
import type { Editor } from "@ydesign/core";
import type { FabricObject } from "fabric";
import { Archive, ArrowRight, Circle, Hexagon, LayoutTemplate, Layers, Minus, Shapes, Square, Star, Triangle, Type, Upload, UserRound } from "lucide-react";
import type { GalleryEntry } from "@/lib/types";
import { assetUrl } from "@/lib/api";
import { addImageFromUrl, addShape, addText, artboardSize, setTextStyle } from "../engine";
import { BUILTIN_PHOTOS, TOOL_ICONS } from "../assets";
import { STARTER_TEMPLATES, type StarterTemplate } from "../templates";
import { LayersPanel } from "./LayersPanel";

export type LeftSection = "templates" | "elements" | "text" | "assets" | "layers" | "mine";

const SECTIONS: { id: LeftSection; label: string; icon: typeof Type }[] = [
  { id: "templates", label: "模板", icon: LayoutTemplate },
  { id: "elements", label: "元素", icon: Shapes },
  { id: "text", label: "文字", icon: Type },
  { id: "assets", label: "素材", icon: Archive },
  { id: "layers", label: "图层", icon: Layers },
  { id: "mine", label: "我的", icon: UserRound },
];

const TEXT_PRESETS = [
  { label: "大标题", text: "在这里输入大标题", fontSize: 72, fontWeight: "bold" },
  { label: "副标题", text: "这是一行副标题", fontSize: 40, fontWeight: "normal" },
  { label: "正文", text: "在这里输入正文内容，双击文字即可编辑。", fontSize: 28, fontWeight: "normal" },
  { label: "标签", text: "NEW · 新品上市", fontSize: 24, fontWeight: "bold" },
];

const SHAPES = [
  { kind: "rect" as const, label: "矩形", icon: Square, svg: TOOL_ICONS.rect },
  { kind: "ellipse" as const, label: "圆形", icon: Circle, svg: TOOL_ICONS.circle },
  { kind: "triangle" as const, label: "三角形", icon: Triangle, svg: TOOL_ICONS.triangle },
  { kind: "line" as const, label: "线条", icon: Minus },
  { kind: "arrow" as const, label: "箭头", icon: ArrowRight },
  { kind: "polygon" as const, label: "多边形", icon: Hexagon, svg: TOOL_ICONS.polygon },
  { kind: "star" as const, label: "星形", icon: Star },
];

export interface SavedDesign {
  entry: GalleryEntry;
  name: string;
  width?: number;
  height?: number;
  thumbnail?: string;
}

export function LeftPanel({
  editor,
  section,
  onSection,
  t,
  designs,
  assets,
  objects,
  selectedIds,
  version,
  onLoadDesign,
  onInsertAsset,
  onUseTemplate,
  onUpload,
  onArtboard,
  onSave,
  onRefresh,
}: {
  editor: Editor;
  section: LeftSection;
  onSection: (s: LeftSection) => void;
  t: (key: string) => string;
  designs: SavedDesign[];
  assets: GalleryEntry[];
  objects: FabricObject[];
  selectedIds: string[];
  version: number;
  onLoadDesign: (id: string) => void;
  onInsertAsset: (entry: GalleryEntry) => void;
  onUseTemplate: (tpl: StarterTemplate) => void;
  onUpload: (file: File) => void;
  onArtboard: (width: number, height: number) => void;
  onSave: () => void;
  onRefresh: () => void;
}) {
  const uploadRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("全部");
  const size = artboardSize(editor);

  const categories = useMemo(() => ["全部", "我的设计", ...Array.from(new Set(STARTER_TEMPLATES.map((t) => t.category)))], []);
  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (category === "我的设计") return [];
    return STARTER_TEMPLATES.filter(
      (tpl) => (category === "全部" || category === tpl.category) && (!q || tpl.name.toLowerCase().includes(q) || tpl.title.toLowerCase().includes(q)),
    );
  }, [search, category]);
  const filteredDesigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (category !== "全部" && category !== "我的设计") return [];
    return designs.filter((d) => !q || d.name.toLowerCase().includes(q));
  }, [designs, search, category]);

  return (
    <>
      <div className="dse-rail">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.id}
              type="button"
              className={`dse-railbtn${section === s.id ? " on" : ""}`}
              title={t(s.label)}
              onClick={() => onSection(s.id)}
            >
              <Icon size={19} />
              <span>{t(s.label)}</span>
            </button>
          );
        })}
        <div className="dse-rail-spacer" />
        <button type="button" className="dse-railbtn" title={t("上传")} onClick={() => uploadRef.current?.click()}>
          <Upload size={19} />
          <span>{t("上传")}</span>
        </button>
        <input
          ref={uploadRef}
          type="file"
          accept="image/*,.svg"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUpload(file);
            e.target.value = "";
          }}
        />
      </div>

      <div className="dse-panel">
        {section !== "layers" && (
          <div className="dse-panel-head">
            <span>{t(SECTIONS.find((s) => s.id === section)?.label ?? "模板")}</span>
          </div>
        )}

        {section === "templates" && (
          <div className="dse-panel-body">
            <div className="dse-tpl-filters">
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <input placeholder="在全部中搜索" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="dse-tplgrid">
              <button
                type="button"
                className="dse-tplcard"
                onClick={() => {
                  onArtboard(1080, 1080);
                  onRefresh();
                }}
              >
                <span className="dse-tplprev blank">＋</span>
                <span className="dse-tplname">空白画板</span>
              </button>
              {filteredTemplates.map((tpl) => (
                <button key={tpl.id} type="button" className="dse-tplcard" onClick={() => onUseTemplate(tpl)}>
                  <span
                    className="dse-tplprev"
                    style={{
                      background: tpl.backgroundImage
                        ? `url(${tpl.backgroundImage}) center/cover no-repeat`
                        : tpl.background,
                      color: tpl.ink,
                      fontFamily:
                        tpl.fontFamily ??
                        (tpl.serif ? 'Georgia, "Songti SC", serif' : "Microsoft YaHei, sans-serif"),
                      textShadow: tpl.backgroundImage ? "0 1px 8px rgba(0,0,0,.55)" : undefined,
                    }}
                  >
                    <b>{tpl.title}</b>
                    {tpl.subtitle && <em style={{ color: tpl.accent }}>{tpl.subtitle}</em>}
                  </span>
                  <span className="dse-tplname">{tpl.name}</span>
                </button>
              ))}
              {filteredDesigns.map((d) => (
                <button key={d.entry.id} type="button" className="dse-tplcard" onClick={() => onLoadDesign(d.entry.id)} title={`打开设计稿 ${d.name}`}>
                  <span className="dse-tplprev">
                    {d.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={d.thumbnail} alt={d.name} />
                    ) : (
                      <b style={{ color: "#8b7f72", fontSize: 12 }}>我的设计</b>
                    )}
                  </span>
                  <span className="dse-tplname">{d.name}</span>
                </button>
              ))}
            </div>
            {filteredTemplates.length === 0 && filteredDesigns.length === 0 && <div className="dse-empty">{t("没有匹配的模板")}</div>}
          </div>
        )}

        {section === "elements" && (
          <div className="dse-panel-body">
            <div className="dse-shapegrid">
              {SHAPES.map((s) => {
                const Icon = s.icon;
                return (
                  <button
                    key={s.kind}
                    type="button"
                    title={t(s.label)}
                    onClick={() => {
                      addShape(editor, s.kind);
                      onRefresh();
                    }}
                  >
                    {s.svg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="dse-iconimg lg" src={s.svg} alt="" />
                    ) : (
                      <Icon size={22} />
                    )}
                    <span>{t(s.label)}</span>
                  </button>
                );
              })}
            </div>
            <div className="dse-label">{t("图片 / 素材")}</div>
            <button type="button" className="dse-upload" onClick={() => uploadRef.current?.click()}>
              <Upload size={16} /> {t("上传图片 / SVG")}
            </button>
            <div className="dse-assetgrid">
              {assets.slice(0, 18).map((a) => (
                <button key={a.id} type="button" title={a.note || a.id} onClick={() => onInsertAsset(a)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={assetUrl(a.id)} alt={a.id} loading="lazy" />
                </button>
              ))}
            </div>
          </div>
        )}

        {section === "text" && (
          <div className="dse-panel-body">
            <button
              type="button"
              className="dse-bigbtn"
              onClick={() => {
                addText(editor);
                onRefresh();
              }}
            >
              <Type size={16} /> {t("添加文字")}
            </button>
            {TEXT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="dse-preset"
                onClick={() => {
                  addText(editor, preset.text);
                  setTextStyle(editor, { fontSize: preset.fontSize, fontWeight: preset.fontWeight });
                  onRefresh();
                }}
              >
                <span style={{ fontSize: Math.min(22, Math.max(13, preset.fontSize / 3)) }}>{preset.label}</span>
                <em>{preset.fontSize}px</em>
              </button>
            ))}
          </div>
        )}

        {section === "assets" && (
          <div className="dse-panel-body">
            <button type="button" className="dse-upload" onClick={() => uploadRef.current?.click()}>
              <Upload size={16} /> {t("上传图片 / SVG")}
            </button>
            <div className="dse-label">内置图片（快图素材）</div>
            <div className="dse-assetgrid">
              {BUILTIN_PHOTOS.map((photo) => (
                <button key={photo.file} type="button" title={photo.label} onClick={() => {
                  void addImageFromUrl(editor, photo.src, photo.label).then(onRefresh);
                }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.src} alt={photo.label} />
                </button>
              ))}
            </div>
            <div className="dse-label">我的素材</div>
            {assets.length === 0 ? (
              <div className="dse-empty">{t("画廊里还没有图片素材。")}</div>
            ) : (
              <div className="dse-assetgrid">
                {assets.map((a) => (
                  <button key={a.id} type="button" title={a.note || a.id} onClick={() => onInsertAsset(a)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={assetUrl(a.id)} alt={a.id} loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {section === "layers" && (
          <LayersPanel editor={editor} objects={objects} selectedIds={selectedIds} version={version} t={t} onRefresh={onRefresh} />
        )}

        {section === "mine" && (
          <div className="dse-panel-body">
            <button type="button" className="dse-bigbtn" onClick={onSave}>
              {t("保存当前设计")}
            </button>
            {designs.length === 0 ? (
              <div className="dse-empty">{t("还没有保存的设计稿。点顶部「保存」后，这里会出现。")}</div>
            ) : (
              <div className="dse-tplgrid">
                {designs.map((d) => (
                  <button key={d.entry.id} type="button" className="dse-tplcard" onClick={() => onLoadDesign(d.entry.id)}>
                    <span className="dse-tplprev">
                      {d.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.thumbnail} alt={d.name} />
                      ) : (
                        <b style={{ color: "#8b7f72", fontSize: 12 }}>设计稿</b>
                      )}
                    </span>
                    <span className="dse-tplname">{d.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="dse-label">
              {t("画板")} {size.width}×{size.height}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
