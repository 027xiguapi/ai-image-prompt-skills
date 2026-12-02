"use client";

/** vue-fabric-editor（MIT）素材：滤镜预览、内置字体、工具/图层图标。 */
export const VFE_ASSETS = "/design-assets/vue-fabric-editor";

export interface FilterPreset {
  id: string;
  label: string;
  file?: string;
  patch: {
    grayscale?: boolean;
    sepia?: boolean;
    invert?: boolean;
    blur?: number;
    brightness?: number;
    contrast?: number;
    saturation?: number;
  };
}

export const FILTER_PRESETS: FilterPreset[] = [
  { id: "original", label: "原图", patch: {} },
  { id: "blackwhite", label: "黑白", file: "BlackWhite.png", patch: { grayscale: true } },
  { id: "sepia", label: "棕褐", file: "Sepia.png", patch: { sepia: true } },
  { id: "brownie", label: "浓郁", file: "Brownie.png", patch: { sepia: true, brightness: -0.04, contrast: 0.16 } },
  { id: "invert", label: "反色", file: "Invert.png", patch: { invert: true } },
  { id: "kodachrome", label: "胶片", file: "Kodachrome.png", patch: { contrast: 0.18, saturation: 0.18 } },
  { id: "polaroid", label: "拍立得", file: "Polaroid.png", patch: { sepia: true, brightness: 0.08, contrast: -0.05 } },
  { id: "vintage", label: "复古", file: "Vintage.png", patch: { sepia: true, brightness: -0.05, contrast: 0.12 } },
  { id: "technicolor", label: "鲜艳", file: "technicolor.png", patch: { saturation: 0.35, contrast: 0.12 } },
];

export function filterPreviewUrl(file: string) {
  return `${VFE_ASSETS}/filters/${file}`;
}

/** 随项目内置的示例图片（来自 vue-fabric-editor 的滤镜预览图，可当素材插入）。 */
export const BUILTIN_PHOTOS = [
  { label: "山野", file: "Vintage.png" },
  { label: "暖阳", file: "Sepia.png" },
  { label: "胶片", file: "Kodachrome.png" },
  { label: "拍立得", file: "Polaroid.png" },
  { label: "浓郁", file: "Brownie.png" },
  { label: "鲜艳", file: "technicolor.png" },
  { label: "黑白", file: "BlackWhite.png" },
  { label: "反色", file: "Invert.png" },
].map((item) => ({ ...item, src: filterPreviewUrl(item.file) }));

export const TOOL_ICONS = {
  rect: `${VFE_ASSETS}/icons/tools/rect.svg`,
  circle: `${VFE_ASSETS}/icons/tools/circle.svg`,
  triangle: `${VFE_ASSETS}/icons/tools/triangle.svg`,
  polygon: `${VFE_ASSETS}/icons/tools/polygon.svg`,
  text: `${VFE_ASSETS}/icons/tools/text.svg`,
  textBox: `${VFE_ASSETS}/icons/tools/textBox.svg`,
  qrCode: `${VFE_ASSETS}/icons/tools/qrCode.svg`,
  barCode: `${VFE_ASSETS}/icons/tools/barCode.svg`,
  draw1: `${VFE_ASSETS}/icons/tools/draw1.svg`,
  draw2: `${VFE_ASSETS}/icons/tools/draw2.svg`,
  draw3: `${VFE_ASSETS}/icons/tools/draw3.svg`,
  draw4: `${VFE_ASSETS}/icons/tools/draw4.svg`,
} as const;

export const ALIGN_ICONS = {
  left: `${VFE_ASSETS}/icons/align/left.svg`,
  centerX: `${VFE_ASSETS}/icons/align/centerX.svg`,
  right: `${VFE_ASSETS}/icons/align/right.svg`,
  top: `${VFE_ASSETS}/icons/align/top.svg`,
  centerY: `${VFE_ASSETS}/icons/align/centerY.svg`,
  bottom: `${VFE_ASSETS}/icons/align/bottom.svg`,
  averageX: `${VFE_ASSETS}/icons/align/averageX.svg`,
  averageY: `${VFE_ASSETS}/icons/align/averageY.svg`,
} as const;

export const LAYER_ICONS = {
  rect: `${VFE_ASSETS}/icons/layer/rect.svg`,
  circle: `${VFE_ASSETS}/icons/layer/circle.svg`,
  triangle: `${VFE_ASSETS}/icons/layer/triangle.svg`,
  polygon: `${VFE_ASSETS}/icons/layer/polygon.svg`,
  image: `${VFE_ASSETS}/icons/layer/image.svg`,
  iText: `${VFE_ASSETS}/icons/layer/iText.svg`,
  textbox: `${VFE_ASSETS}/icons/layer/textbox.svg`,
  group: `${VFE_ASSETS}/icons/layer/group.svg`,
  default: `${VFE_ASSETS}/icons/layer/default.svg`,
} as const;

export const GROUP_ICONS = {
  group: `${VFE_ASSETS}/icons/group/group.svg`,
  unGroup: `${VFE_ASSETS}/icons/group/unGroup.svg`,
} as const;
