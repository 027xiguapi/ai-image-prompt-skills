"use client";

import type { Editor } from "@ydesign/core";
import { FabricImage as FabricImageClass, Rect, Textbox as TextboxClass } from "fabric";
import type { FabricImage, FabricObject, Textbox } from "fabric";
import { Copy, Eye, EyeOff, ImageOff, Lock, Scissors, Trash2, Unlock, Wand2 } from "lucide-react";
import { useMemo } from "react";
import type { FiltersState } from "../engine";
import {
  ARTBOARD_PRESETS,
  EMPTY_FILTERS,
  align,
  applyFilters,
  artboardSize,
  distribute,
  duplicateSelection,
  filterStateOf,
  groupSelection,
  removeImageMask,
  removeSelection,
  setAngle,
  setCornerRadius,
  setDimension,
  setGradient,
  setNoFill,
  setObjectName,
  setOpacity,
  setPosition,
  setShadow,
  setSolidFill,
  setStroke,
  setTextStyle,
  toggleLock,
  toggleVisible,
  ungroupSelection,
} from "../engine";
import { ALIGN_ICONS, FILTER_PRESETS, filterPreviewUrl } from "../assets";
import { ColorField, Field, NumberField, Segment, Section, SliderField } from "./fields";

function fillOf(obj: FabricObject | undefined) {
  const fill = obj?.fill;
  if (!fill) return { kind: "none" as const };
  if (typeof fill === "string") return { kind: "solid" as const, color: fill };
  const g = fill as unknown as { type?: string; colorStops?: { color: string }[] };
  if (g.type === "linear" || g.type === "radial") {
    return {
      kind: g.type as "linear" | "radial",
      from: g.colorStops?.[0]?.color ?? "#ffffff",
      to: g.colorStops?.[1]?.color ?? "#000000",
    };
  }
  return { kind: "solid" as const, color: "#cccccc" };
}

export function Inspector({
  editor,
  selection,
  version,
  t,
  background,
  rulers,
  guides,
  fonts,
  onFont,
  onArtboard,
  onCropImage,
  onReplaceImage,
  onBackground,
  onToggleRulers,
  onToggleGuides,
  onRefresh,
}: {
  editor: Editor;
  selection: FabricObject[];
  version: number;
  t: (key: string) => string;
  background: string;
  rulers: boolean;
  guides: boolean;
  fonts: { family: string; label: string }[];
  onFont: (family: string) => void;
  onArtboard: (width: number, height: number) => void;
  onCropImage: (img: FabricImage) => void;
  onReplaceImage: () => void;
  onBackground: (color: string) => void;
  onToggleRulers: () => void;
  onToggleGuides: () => void;
  onRefresh: () => void;
}) {
  const first = selection[0];
  const size = artboardSize(editor);
  const fill = useMemo(() => fillOf(first), [first, version]);
  const text = first instanceof TextboxClass ? (first as Textbox) : null;
  const image = first instanceof FabricImageClass ? (first as FabricImage) : null;
  const imageFilters: FiltersState = useMemo(() => (image ? filterStateOf(image) : EMPTY_FILTERS), [image, version]);
  const shadow = first?.shadow as unknown as { color?: string; blur?: number; offsetX?: number; offsetY?: number } | null;
  const locked = Boolean((first as FabricObject & { locked?: boolean })?.locked);
  const hasMask = Boolean(image?.clipPath);
  const hasImageStroke = Boolean(image && (image.strokeWidth ?? 0) > 0);

  const dash: "solid" | "dash" | "dot" = Array.isArray(first?.strokeDashArray)
    ? (first?.strokeDashArray?.[0] ?? 0) <= 3
      ? "dot"
      : "dash"
    : "solid";

  if (!first) {
    return (
      <div className="dse-inspector" data-version={version}>
        <Section title={t("画板")}>
          <div className="dse-presets">
            {ARTBOARD_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className={size.width === p.width && size.height === p.height ? "on" : ""}
                onClick={() => {
                  onArtboard(p.width, p.height);
                  onRefresh();
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="dse-grid2">
            <NumberField label={t("宽")} value={size.width} onChange={(v) => { onArtboard(v, size.height); onRefresh(); }} min={16} />
            <NumberField label={t("高")} value={size.height} onChange={(v) => { onArtboard(size.width, v); onRefresh(); }} min={16} />
          </div>
          <ColorField label={t("背景")} value={background} onChange={onBackground} />
          <div className="dse-row">
            <button type="button" className={`dse-toggle${rulers ? " on" : ""}`} onClick={onToggleRulers}>
              {t("标尺")}
            </button>
            <button type="button" className={`dse-toggle${guides ? " on" : ""}`} onClick={onToggleGuides}>
              {t("辅助线")}
            </button>
          </div>
        </Section>
        <div className="dse-empty">{t("选择画布上的元素后可编辑属性")}</div>
      </div>
    );
  }

  return (
    <div className="dse-inspector" data-version={version}>
      <Section title={t("快捷操作")}>
        <div className="dse-quickrow">
          <Quick title={locked ? t("解锁") : t("锁定")} onClick={() => { toggleLock(editor, first); onRefresh(); }}>
            {locked ? <Lock size={15} /> : <Unlock size={15} />}
          </Quick>
          <Quick title={t("原位复制")} onClick={() => { duplicateSelection(editor); onRefresh(); }}>
            <Copy size={15} />
          </Quick>
          <Quick title={t("隐藏")} onClick={() => { toggleVisible(editor, first); onRefresh(); }}>
            {first.visible ? <EyeOff size={15} /> : <Eye size={15} />}
          </Quick>
          <Quick title={t("删除")} danger onClick={() => { removeSelection(editor); onRefresh(); }}>
            <Trash2 size={15} />
          </Quick>
        </div>
        <div className="dse-centerrow">
          <button type="button" onClick={() => { align(editor, "center"); onRefresh(); }}>水平居中</button>
          <button type="button" onClick={() => { align(editor, "middle"); onRefresh(); }}>垂直居中</button>
        </div>
      </Section>

      <Section title={t("对齐")}>
        <div className="dse-arrange">
          {[
            { title: t("左对齐"), src: ALIGN_ICONS.left, action: () => align(editor, "left") },
            { title: t("水平居中"), src: ALIGN_ICONS.centerX, action: () => align(editor, "center") },
            { title: t("右对齐"), src: ALIGN_ICONS.right, action: () => align(editor, "right") },
            { title: t("顶对齐"), src: ALIGN_ICONS.top, action: () => align(editor, "top") },
            { title: t("垂直居中"), src: ALIGN_ICONS.centerY, action: () => align(editor, "middle") },
            { title: t("底对齐"), src: ALIGN_ICONS.bottom, action: () => align(editor, "bottom") },
            { title: t("水平分布"), src: ALIGN_ICONS.averageX, action: () => distribute(editor, "x") },
            { title: t("垂直分布"), src: ALIGN_ICONS.averageY, action: () => distribute(editor, "y") },
          ].map((item) => (
            <button
              key={item.title}
              type="button"
              className="dse-iconbtn"
              title={item.title}
              aria-label={item.title}
              onClick={() => {
                item.action();
                onRefresh();
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="dse-iconimg" src={item.src} alt="" />
            </button>
          ))}
        </div>
        {selection.length > 1 && (
          <div className="dse-row">
            <button type="button" onClick={() => { groupSelection(editor); onRefresh(); }}>{t("组合")}</button>
            <button type="button" onClick={() => { ungroupSelection(editor); onRefresh(); }}>{t("取消组合")}</button>
          </div>
        )}
      </Section>

      {image && (
        <>
          <Section title={t("图片操作")}>
            <div className="dse-imgactions">
              <button type="button" onClick={onReplaceImage}><ImageOff size={14} /> {t("替换图片")}</button>
              <button type="button" onClick={() => onCropImage(image)}><Scissors size={14} /> 添加裁切</button>
              <button type="button" disabled={!hasMask} onClick={() => { removeImageMask(editor); onRefresh(); }}>
                移除裁切
              </button>
            </div>
          </Section>

          <Section title={t("图片滤镜")}>
            <details className="dse-fold" open>
              <summary>简单滤镜</summary>
              <div className="dse-filtergrid">
                {FILTER_PRESETS.map((preset) => {
                  const active = isPresetActive(imageFilters, preset.patch);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`dse-filtercard${active ? " on" : ""}`}
                      title={preset.label}
                      onClick={() => {
                        applyFilters(editor, { ...EMPTY_FILTERS, ...preset.patch });
                        onRefresh();
                      }}
                    >
                      <span>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={preset.file ? filterPreviewUrl(preset.file) : image.getSrc()} alt={preset.label} />
                      </span>
                      <em>{preset.label}</em>
                    </button>
                  );
                })}
              </div>
              <div className="dse-row">
                <button type="button" className="dse-toggle" onClick={() => { applyFilters(editor, { ...EMPTY_FILTERS }); onRefresh(); }}>
                  <Wand2 size={12} /> 清除滤镜
                </button>
              </div>
            </details>
            <details className="dse-fold">
              <summary>复杂滤镜</summary>
              <SliderField label={t("模糊")} min={0} max={0.5} step={0.01} value={imageFilters.blur} onChange={(v) => { applyFilters(editor, { ...imageFilters, blur: v }); onRefresh(); }} />
              <SliderField label={t("亮度")} min={-0.5} max={0.5} step={0.01} value={imageFilters.brightness} onChange={(v) => { applyFilters(editor, { ...imageFilters, brightness: v }); onRefresh(); }} />
              <SliderField label={t("对比度")} min={-0.5} max={0.5} step={0.01} value={imageFilters.contrast} onChange={(v) => { applyFilters(editor, { ...imageFilters, contrast: v }); onRefresh(); }} />
              <SliderField label={t("饱和度")} min={-0.5} max={0.5} step={0.01} value={imageFilters.saturation} onChange={(v) => { applyFilters(editor, { ...imageFilters, saturation: v }); onRefresh(); }} />
            </details>
          </Section>

          <Section title={t("图像描边")}>
            <div className="dse-row">
              <span className="dse-muted">启用图像描边</span>
              <button
                type="button"
                className={`dse-switch${hasImageStroke ? " on" : ""}`}
                onClick={() => {
                  setStroke(editor, "#b0392a", hasImageStroke ? 0 : 4, null);
                  onRefresh();
                }}
                aria-label="启用图像描边"
              >
                <span />
              </button>
            </div>
            {hasImageStroke && (
              <>
                <ColorField label={t("颜色")} value={String(image.stroke ?? "#b0392a")} onChange={(c) => { setStroke(editor, c, image.strokeWidth || 4, null); onRefresh(); }} />
                <SliderField label={t("宽度")} min={0} max={24} step={0.5} value={image.strokeWidth ?? 4} onChange={(v) => { setStroke(editor, String(image.stroke ?? "#b0392a"), v, null); onRefresh(); }} format={(v) => `${v}px`} />
              </>
            )}
          </Section>
        </>
      )}

      {text && (
        <Section title={t("文字")}>
          <Field label={t("字体")} wide>
            <select value={text.fontFamily ?? ""} onChange={(e) => { onFont(e.target.value); onRefresh(); }}>
              {fonts.map((f) => (
                <option key={f.family} value={f.family}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="dse-grid2">
            <NumberField label={t("字号")} value={text.fontSize ?? 48} onChange={(v) => { setTextStyle(editor, { fontSize: Math.max(6, v) }); onRefresh(); }} min={6} />
            <NumberField label={t("行高")} value={text.lineHeight ?? 1.16} step={0.05} onChange={(v) => { setTextStyle(editor, { lineHeight: v }); onRefresh(); }} />
          </div>
          <div className="dse-row">
            <button type="button" className={text.fontWeight === "bold" ? "on" : ""} onClick={() => { setTextStyle(editor, { fontWeight: text.fontWeight === "bold" ? "normal" : "bold" }); onRefresh(); }}>
              {t("加粗")}
            </button>
            <button type="button" className={text.fontStyle === "italic" ? "on" : ""} onClick={() => { setTextStyle(editor, { fontStyle: text.fontStyle === "italic" ? "normal" : "italic" }); onRefresh(); }}>
              {t("斜体")}
            </button>
            <button type="button" className={text.underline ? "on" : ""} onClick={() => { setTextStyle(editor, { underline: !text.underline }); onRefresh(); }}>
              {t("下划线")}
            </button>
          </div>
          <Segment
            small
            value={(text.textAlign ?? "left") as "left" | "center" | "right"}
            onChange={(v) => { setTextStyle(editor, { textAlign: v }); onRefresh(); }}
            options={[
              { value: "left", label: "左" },
              { value: "center", label: "中" },
              { value: "right", label: "右" },
            ]}
          />
          <SliderField label={t("字距")} min={-50} max={300} step={5} value={text.charSpacing ?? 0} onChange={(v) => { setTextStyle(editor, { charSpacing: v }); onRefresh(); }} />
        </Section>
      )}

      {!image && (
        <Section title={t("填充")}>
          <Segment
            small
            value={fill.kind}
            onChange={(kind) => {
              if (kind === "none") {
                setNoFill(editor);
                onRefresh();
              } else if (kind === "solid") {
                setSolidFill(editor, fill.kind === "solid" ? fill.color : "#d9b48f");
                onRefresh();
              } else {
                setGradient(editor, {
                  type: kind,
                  from: fill.kind === "linear" || fill.kind === "radial" ? fill.from : "#f7e6e1",
                  to: fill.kind === "linear" || fill.kind === "radial" ? fill.to : "#b0392a",
                  angle: 0,
                });
                onRefresh();
              }
            }}
            options={[
              { value: "none", label: t("无填充") },
              { value: "solid", label: t("纯色") },
              { value: "linear", label: t("线性渐变") },
              { value: "radial", label: t("径向渐变") },
            ]}
          />
          {fill.kind === "solid" && <ColorField label={t("颜色")} value={fill.color} onChange={(c) => { setSolidFill(editor, c); onRefresh(); }} />}
          {(fill.kind === "linear" || fill.kind === "radial") && (
            <>
              <ColorField label={t("起始颜色")} value={fill.from} onChange={(c) => { setGradient(editor, { type: fill.kind as "linear" | "radial", from: c, to: fill.to, angle: gradientAngle(first) }); onRefresh(); }} />
              <ColorField label={t("结束颜色")} value={fill.to} onChange={(c) => { setGradient(editor, { type: fill.kind as "linear" | "radial", from: fill.from, to: c, angle: gradientAngle(first) }); onRefresh(); }} />
              {fill.kind === "linear" && (
                <SliderField label={t("角度")} min={0} max={360} step={1} value={gradientAngle(first)} format={(v) => `${Math.round(v)}°`} onChange={(v) => { setGradient(editor, { type: "linear", from: fill.from, to: fill.to, angle: v }); onRefresh(); }} />
              )}
            </>
          )}
          {!text && (
            <NumberField label={t("圆角")} value={first instanceof Rect ? first.rx ?? 0 : 0} onChange={(v) => { setCornerRadius(editor, Math.max(0, v)); onRefresh(); }} min={0} />
          )}
        </Section>
      )}

      {!image && (
        <Section title={t("描边")}>
          <ColorField label={t("颜色")} value={String(first.stroke ?? "#2a2320")} onChange={(c) => { setStroke(editor, c, first.strokeWidth || 2, dashArray(dash)); onRefresh(); }} />
          <SliderField label={t("宽度")} min={0} max={24} step={0.5} value={first.strokeWidth ?? 0} onChange={(v) => { setStroke(editor, String(first.stroke ?? "#2a2320"), v, dashArray(dash)); onRefresh(); }} format={(v) => `${v}px`} />
          <Segment
            small
            value={dash}
            onChange={(d) => { setStroke(editor, String(first.stroke ?? "#2a2320"), first.strokeWidth || 2, dashArray(d)); onRefresh(); }}
            options={[
              { value: "solid", label: "实线" },
              { value: "dash", label: "虚线" },
              { value: "dot", label: "点线" },
            ]}
          />
        </Section>
      )}

      <Section title={t("阴影")}>
        <div className="dse-row">
          <span className="dse-muted">启用阴影</span>
          <button
            type="button"
            className={`dse-switch${shadow ? " on" : ""}`}
            onClick={() => {
              setShadow(editor, shadow ? { enabled: false, color: "#000000", blur: 0, offsetX: 0, offsetY: 0 } : { enabled: true, color: "#00000033", blur: 16, offsetX: 0, offsetY: 8 });
              onRefresh();
            }}
            aria-label="启用阴影"
          >
            <span />
          </button>
        </div>
        {shadow && (
          <>
            <ColorField label={t("颜色")} value={shadow.color ?? "#000000"} onChange={(c) => { setShadow(editor, { enabled: true, color: c, blur: shadow.blur ?? 16, offsetX: shadow.offsetX ?? 0, offsetY: shadow.offsetY ?? 8 }); onRefresh(); }} />
            <SliderField label={t("模糊")} min={0} max={80} step={1} value={shadow.blur ?? 16} onChange={(v) => { setShadow(editor, { enabled: true, color: shadow.color ?? "#000000", blur: v, offsetX: shadow.offsetX ?? 0, offsetY: shadow.offsetY ?? 8 }); onRefresh(); }} />
            <div className="dse-grid2">
              <NumberField label="X 偏移" value={shadow.offsetX ?? 0} onChange={(v) => { setShadow(editor, { enabled: true, color: shadow.color ?? "#000000", blur: shadow.blur ?? 16, offsetX: v, offsetY: shadow.offsetY ?? 8 }); onRefresh(); }} />
              <NumberField label="Y 偏移" value={shadow.offsetY ?? 8} onChange={(v) => { setShadow(editor, { enabled: true, color: shadow.color ?? "#000000", blur: shadow.blur ?? 16, offsetX: shadow.offsetX ?? 0, offsetY: v }); onRefresh(); }} />
            </div>
          </>
        )}
      </Section>

      <Section title={t("位置信息")}>
        <div className="dse-grid2">
          <NumberField label="X轴" value={first.left ?? 0} onChange={(v) => { setPosition(editor, "left", v); onRefresh(); }} />
          <NumberField label="Y轴" value={first.top ?? 0} onChange={(v) => { setPosition(editor, "top", v); onRefresh(); }} />
          <NumberField label={t("宽")} value={first.getScaledWidth()} onChange={(v) => { setDimension(editor, "width", v); onRefresh(); }} min={1} />
          <NumberField label={t("高")} value={first.getScaledHeight()} onChange={(v) => { setDimension(editor, "height", v); onRefresh(); }} min={1} />
        </div>
        <SliderField
          label={t("旋转")}
          min={-180}
          max={180}
          step={1}
          value={Math.round(first.angle ?? 0)}
          format={(v) => `${v}°`}
          onChange={(v) => { setAngle(editor, v); onRefresh(); }}
        />
        <SliderField
          label={t("透明度")}
          min={0}
          max={100}
          step={1}
          value={Math.round((first.opacity ?? 1) * 100)}
          format={(v) => `${v}%`}
          onChange={(v) => { setOpacity(editor, Math.max(0, Math.min(1, v / 100))); onRefresh(); }}
        />
      </Section>

      <Section title={t("图层")}>
        <Field label={t("名称")} wide>
          <input
            key={String(first.id)}
            defaultValue={String((first as FabricObject & { name?: string }).name ?? "")}
            onBlur={(e) => { setObjectName(editor, e.target.value); onRefresh(); }}
          />
        </Field>
        <div className="dse-muted">{locked ? "已锁定（图层面板可解锁）" : "未锁定"} · {String(first.type)}</div>
      </Section>
    </div>
  );
}

function isPresetActive(filters: FiltersState, patch: Record<string, unknown>) {
  const keys = ["grayscale", "sepia", "invert"] as const;
  const numbers = ["blur", "brightness", "contrast", "saturation"] as const;
  const boolOn = keys.filter((k) => filters[k]);
  const expectBools = keys.filter((k) => Boolean(patch[k]));
  if (boolOn.join(",") !== expectBools.join(",")) return false;
  return numbers.every((k) => Math.abs((filters[k] ?? 0) - Number(patch[k] ?? 0)) < 0.001);
}

function Quick({ title, onClick, children, danger }: { title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button type="button" className={`dse-iconbtn${danger ? " danger" : ""}`} title={title} aria-label={title} onClick={onClick}>
      {children}
    </button>
  );
}

function dashArray(kind: "solid" | "dash" | "dot"): number[] | null {
  if (kind === "dash") return [12, 8];
  if (kind === "dot") return [2, 6];
  return null;
}

function gradientAngle(obj: FabricObject | undefined): number {
  const g = obj?.fill as unknown as { coords?: { x1?: number; y1?: number; x2?: number; y2?: number } } | undefined;
  if (!g?.coords) return 0;
  const { x1 = 0, y1 = 0, x2 = 0, y2 = 0 } = g.coords;
  return Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI);
}
