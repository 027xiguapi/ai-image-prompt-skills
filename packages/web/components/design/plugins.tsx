"use client";

/**
 * 轻量插件注册表（对应 vue-fabric-editor 的「插件化架构」）
 *
 * 内置功能本身也用插件形式装配：工具栏插入项、右键菜单项、快捷键命令。
 * 外部扩展只需调用 registerDesignPlugin()，无需改编辑器主体。
 */
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  Barcode,
  Circle,
  FileCode2,
  Hexagon,
  Image as ImageIcon,
  Minus,
  PenTool,
  QrCode,
  Square,
  Star,
  Triangle,
  Type,
  Waves,
} from "lucide-react";
import type { Editor } from "@ydesign/core";
import { ActiveSelection } from "fabric";
import type { FabricObject } from "fabric";
import {
  addBarcode,
  addImageFile,
  addQrCode,
  addShape,
  addSvg,
  addText,
  addWatermark,
  copySelection,
  distribute,
  duplicateSelection,
  getSelected,
  groupSelection,
  hasClipboard,
  layerAction,
  pasteClipboard,
  removeSelection,
  toggleDrawing,
  toggleLock,
  toggleVisible,
  ungroupSelection,
} from "./engine";

export interface PluginContext {
  editor: Editor;
  prompt: (title: string, defaultValue?: string) => Promise<string | null>;
  pickFile: (accept: string) => Promise<File | null>;
  notify: (message: string, error?: boolean) => void;
}

export interface ToolbarItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  group: "insert" | "draw" | "arrange" | "misc";
  order?: number;
  active?: (ctx: PluginContext) => boolean;
  onSelect: (ctx: PluginContext) => void | Promise<void>;
}

export interface ContextMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  divider?: boolean;
  when?: (selection: FabricObject[]) => boolean;
  onSelect: (ctx: PluginContext) => void | Promise<void>;
}

export interface ShortcutItem {
  id: string;
  keys: string;
  description: string;
  onSelect: (ctx: PluginContext) => void | Promise<void>;
}

export interface DesignPlugin {
  id: string;
  name: string;
  toolbar?: ToolbarItem[];
  contextMenu?: ContextMenuItem[];
  shortcuts?: ShortcutItem[];
  setup?: (ctx: PluginContext) => void;
}

const toolbarItems: ToolbarItem[] = [];
const contextItems: ContextMenuItem[] = [];
const shortcutItems: ShortcutItem[] = [];
const registered: DesignPlugin[] = [];

export function registerDesignPlugin(plugin: DesignPlugin) {
  if (registered.some((p) => p.id === plugin.id)) return;
  registered.push(plugin);
  if (plugin.toolbar) toolbarItems.push(...plugin.toolbar);
  if (plugin.contextMenu) contextItems.push(...plugin.contextMenu);
  if (plugin.shortcuts) shortcutItems.push(...plugin.shortcuts);
}

export function getToolbarItems(group?: ToolbarItem["group"]) {
  const list = [...toolbarItems].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  return group ? list.filter((i) => i.group === group) : list;
}

export function getContextMenuItems(selection: FabricObject[]) {
  return contextItems.filter((item) => (item.when ? item.when(selection) : true));
}

export function getShortcutItems() {
  return [...shortcutItems];
}

export function listPlugins() {
  return registered.map((p) => ({ id: p.id, name: p.name }));
}

/* ---------------- 内置插件 ---------------- */

const hasSelection = (sel: FabricObject[]) => sel.length > 0;
const hasMulti = (sel: FabricObject[]) => sel.length > 1;
const hasSingleImage = (sel: FabricObject[]) => sel.length === 1 && sel[0].type === "image";

const insertPlugin: DesignPlugin = {
  id: "builtin.insert",
  name: "基础插入",
  toolbar: [
    {
      id: "text",
      label: "文字",
      icon: Type,
      group: "insert",
      order: 10,
      onSelect: ({ editor }) => void addText(editor),
    },
    {
      id: "rect",
      label: "矩形",
      icon: Square,
      group: "insert",
      order: 20,
      onSelect: ({ editor }) => void addShape(editor, "rect"),
    },
    {
      id: "ellipse",
      label: "圆形",
      icon: Circle,
      group: "insert",
      order: 21,
      onSelect: ({ editor }) => void addShape(editor, "ellipse"),
    },
    {
      id: "triangle",
      label: "三角形",
      icon: Triangle,
      group: "insert",
      order: 22,
      onSelect: ({ editor }) => void addShape(editor, "triangle"),
    },
    {
      id: "line",
      label: "线条",
      icon: Minus,
      group: "insert",
      order: 23,
      onSelect: ({ editor }) => void addShape(editor, "line"),
    },
    {
      id: "arrow",
      label: "箭头",
      icon: ArrowRight,
      group: "insert",
      order: 24,
      onSelect: ({ editor }) => void addShape(editor, "arrow"),
    },
    {
      id: "polygon",
      label: "多边形",
      icon: Hexagon,
      group: "insert",
      order: 25,
      onSelect: ({ editor }) => void addShape(editor, "polygon"),
    },
    {
      id: "star",
      label: "星形",
      icon: Star,
      group: "insert",
      order: 26,
      onSelect: ({ editor }) => void addShape(editor, "star"),
    },
    {
      id: "image",
      label: "图片",
      icon: ImageIcon,
      group: "insert",
      order: 30,
      onSelect: async ({ editor, pickFile, notify }) => {
        const file = await pickFile("image/*");
        if (!file) return;
        await addImageFile(editor, file);
        notify("图片已插入");
      },
    },
    {
      id: "svg",
      label: "SVG",
      icon: FileCode2,
      group: "insert",
      order: 31,
      onSelect: async ({ editor, pickFile, notify }) => {
        const file = await pickFile(".svg,image/svg+xml");
        if (!file) return;
        await addSvg(editor, await file.text(), file.name.replace(/\.svg$/i, ""));
        notify("SVG 已插入");
      },
    },
  ],
};

const drawPlugin: DesignPlugin = {
  id: "builtin.draw",
  name: "自由绘制",
  toolbar: [
    {
      id: "brush",
      label: "画笔",
      icon: PenTool,
      group: "draw",
      order: 40,
      active: ({ editor }) => Boolean(editor.customCanvas.canvas.isDrawingMode),
      onSelect: ({ editor, notify }) => {
        const on = !editor.customCanvas.canvas.isDrawingMode;
        toggleDrawing(editor, on, { color: "#2a2320", width: 4 });
        notify(on ? "画笔已开启，拖动画布即可绘制" : "画笔已关闭");
      },
    },
  ],
};

const qrPlugin: DesignPlugin = {
  id: "builtin.qr",
  name: "二维码与条形码",
  toolbar: [
    {
      id: "qrcode",
      label: "二维码",
      icon: QrCode,
      group: "insert",
      order: 50,
      onSelect: async ({ editor, prompt, notify }) => {
        const text = await prompt("二维码内容", "https://");
        if (!text) return;
        await addQrCode(editor, text);
        notify("二维码已插入");
      },
    },
    {
      id: "barcode",
      label: "条形码",
      icon: Barcode,
      group: "insert",
      order: 51,
      onSelect: async ({ editor, prompt, notify }) => {
        const text = await prompt("条形码内容", "MEDIAFORGE-001");
        if (!text) return;
        await addBarcode(editor, text);
        notify("条形码已插入");
      },
    },
  ],
};

const watermarkPlugin: DesignPlugin = {
  id: "builtin.watermark",
  name: "水印",
  toolbar: [
    {
      id: "watermark",
      label: "水印",
      icon: Waves,
      group: "insert",
      order: 60,
      onSelect: () => {
        // 由编辑器弹窗接管（需要平铺/透明度选项）
        window.dispatchEvent(new CustomEvent("mf:design:watermark"));
      },
    },
  ],
};

const arrangePlugin: DesignPlugin = {
  id: "builtin.arrange",
  name: "排列与图层",
  contextMenu: [
    {
      id: "copy",
      label: "复制",
      shortcut: "Ctrl+C",
      when: hasSelection,
      onSelect: ({ editor }) => copySelection(editor),
    },
    {
      id: "paste",
      label: "粘贴",
      shortcut: "Ctrl+V",
      when: () => hasClipboard(),
      onSelect: ({ editor }) => void pasteClipboard(editor),
    },
    {
      id: "duplicate",
      label: "原位复制",
      shortcut: "Ctrl+D",
      when: hasSelection,
      onSelect: ({ editor }) => duplicateSelection(editor),
    },
    { id: "div1", label: "", divider: true, when: () => true, onSelect: () => {} },
    {
      id: "front",
      label: "置顶",
      when: hasSelection,
      onSelect: ({ editor }) => layerAction(editor, "front"),
    },
    {
      id: "forward",
      label: "上移一层",
      when: hasSelection,
      onSelect: ({ editor }) => layerAction(editor, "forward"),
    },
    {
      id: "backward",
      label: "下移一层",
      when: hasSelection,
      onSelect: ({ editor }) => layerAction(editor, "backward"),
    },
    {
      id: "back",
      label: "置底",
      when: hasSelection,
      onSelect: ({ editor }) => layerAction(editor, "back"),
    },
    { id: "div2", label: "", divider: true, when: () => true, onSelect: () => {} },
    {
      id: "group",
      label: "组合",
      shortcut: "Ctrl+G",
      when: hasMulti,
      onSelect: ({ editor }) => groupSelection(editor),
    },
    {
      id: "ungroup",
      label: "取消组合",
      shortcut: "Ctrl+Shift+G",
      when: hasSelection,
      onSelect: ({ editor }) => ungroupSelection(editor),
    },
    { id: "div3", label: "", divider: true, when: () => true, onSelect: () => {} },
    {
      id: "lock",
      label: "锁定 / 解锁",
      when: hasSelection,
      onSelect: ({ editor }) => {
        const obj = getSelected(editor)[0];
        if (obj) toggleLock(editor, obj);
      },
    },
    {
      id: "hide",
      label: "显示 / 隐藏",
      when: hasSelection,
      onSelect: ({ editor }) => {
        const obj = getSelected(editor)[0];
        if (obj) toggleVisible(editor, obj);
      },
    },
    {
      id: "delete",
      label: "删除",
      shortcut: "Delete",
      danger: true,
      when: hasSelection,
      onSelect: ({ editor }) => removeSelection(editor),
    },
  ],
  shortcuts: [
    { id: "undo", keys: "mod+z", description: "撤销", onSelect: ({ editor }) => editor.historyHandler.undo() },
    { id: "redo", keys: "mod+shift+z", description: "重做", onSelect: ({ editor }) => editor.historyHandler.redo() },
    { id: "redo2", keys: "mod+y", description: "重做", onSelect: ({ editor }) => editor.historyHandler.redo() },
    { id: "copy", keys: "mod+c", description: "复制", onSelect: ({ editor }) => copySelection(editor) },
    { id: "paste", keys: "mod+v", description: "粘贴", onSelect: ({ editor }) => void pasteClipboard(editor) },
    { id: "duplicate", keys: "mod+d", description: "原位复制", onSelect: ({ editor }) => duplicateSelection(editor) },
    { id: "delete", keys: "delete", description: "删除", onSelect: ({ editor }) => removeSelection(editor) },
    { id: "backspace", keys: "backspace", description: "删除", onSelect: ({ editor }) => removeSelection(editor) },
    { id: "group", keys: "mod+g", description: "组合", onSelect: ({ editor }) => groupSelection(editor) },
    { id: "ungroup", keys: "mod+shift+g", description: "取消组合", onSelect: ({ editor }) => ungroupSelection(editor) },
    { id: "selectAll", keys: "mod+a", description: "全选", onSelect: ({ editor }) => {
      const canvas = editor.customCanvas.canvas;
      const objs = canvas.getObjects().filter((o: FabricObject) => o.id !== "workarea" && o.visible);
      if (objs.length) {
        canvas.discardActiveObject();
        canvas.setActiveObject(new ActiveSelection(objs, { canvas }));
        canvas.requestRenderAll();
      }
    } },
    { id: "distX", keys: "mod+shift+h", description: "水平分布", onSelect: ({ editor }) => distribute(editor, "x") },
    { id: "distY", keys: "mod+shift+v", description: "垂直分布", onSelect: ({ editor }) => distribute(editor, "y") },
  ],
};

installBuiltins();

function installBuiltins() {
  for (const plugin of [insertPlugin, drawPlugin, qrPlugin, watermarkPlugin, arrangePlugin]) {
    registerDesignPlugin(plugin);
  }
}

// 图片专属右键项（放在单独插件里，便于以后扩展图片处理）
registerDesignPlugin({
  id: "builtin.image",
  name: "图片处理",
  contextMenu: [
    {
      id: "image-edit",
      label: "图片替换 / 裁剪 / 滤镜",
      when: hasSingleImage,
      onSelect: () => {
        window.dispatchEvent(new CustomEvent("mf:design:focus-image"));
      },
    },
  ],
});

