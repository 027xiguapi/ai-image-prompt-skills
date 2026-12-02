"use client";

import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, Trash2, Unlock } from "lucide-react";
import { GROUP_ICONS, LAYER_ICONS } from "../assets";
import type { Editor } from "@ydesign/core";
import type { FabricObject } from "fabric";
import { getSelected, layerAction, removeSelection, selectObject, toggleLock, toggleVisible, ungroupSelection, groupSelection } from "../engine";
import { IconButton } from "./fields";

export function LayersPanel({
  editor,
  objects,
  selectedIds,
  version,
  t,
  onRefresh,
}: {
  editor: Editor;
  objects: FabricObject[];
  selectedIds: string[];
  version: number;
  t: (key: string) => string;
  onRefresh: () => void;
}) {
  const rows = [...objects].reverse();

  function typeIcon(obj: FabricObject) {
    if (obj.type === "textbox") return LAYER_ICONS.textbox;
    if (obj.type === "text" || obj.type === "i-text") return LAYER_ICONS.iText;
    if (obj.type === "image") return LAYER_ICONS.image;
    if (obj.type === "group") return LAYER_ICONS.group;
    if (obj.type === "rect") return LAYER_ICONS.rect;
    if (obj.type === "circle" || obj.type === "ellipse") return LAYER_ICONS.circle;
    if (obj.type === "triangle") return LAYER_ICONS.triangle;
    if (obj.type === "polygon") return LAYER_ICONS.polygon;
    return LAYER_ICONS.default;
  }

  function pick(obj: FabricObject) {
    selectObject(editor, obj);
    onRefresh();
  }

  return (
    <div className="dse-layers" data-version={version}>
      <div className="dse-layers-head">
        <span>{t("图层")}</span>
        <div className="dse-layers-acts">
          <IconButton title={t("组合")} onClick={() => { groupSelection(editor); onRefresh(); }} disabled={getSelected(editor).length < 2}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="dse-iconimg" src={GROUP_ICONS.group} alt="" />
          </IconButton>
          <IconButton title={t("取消组合")} onClick={() => { ungroupSelection(editor); onRefresh(); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="dse-iconimg" src={GROUP_ICONS.unGroup} alt="" />
          </IconButton>
          <IconButton title={t("上移一层")} onClick={() => { layerAction(editor, "forward"); onRefresh(); }}>
            <ChevronUp size={14} />
          </IconButton>
          <IconButton title={t("下移一层")} onClick={() => { layerAction(editor, "backward"); onRefresh(); }}>
            <ChevronDown size={14} />
          </IconButton>
          <IconButton title={t("删除")} danger onClick={() => { removeSelection(editor); onRefresh(); }}>
            <Trash2 size={14} />
          </IconButton>
        </div>
      </div>
      <div className="dse-layer-list">
        {rows.length === 0 && <div className="dse-empty">{t("画布是空的，从左侧插入元素")}</div>}
        {rows.map((obj) => {
          const locked = Boolean((obj as FabricObject & { locked?: boolean }).locked);
          const on = selectedIds.includes(String(obj.id ?? ""));
          return (
            <div key={String(obj.id ?? Math.random())} className={`dse-layer${on ? " on" : ""}`} onClick={() => pick(obj)}>
              <button
                type="button"
                className="dse-layer-eye"
                title={obj.visible ? t("隐藏") : t("显示")}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleVisible(editor, obj);
                  onRefresh();
                }}
              >
                {obj.visible ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
              <button
                type="button"
                className={`dse-layer-lock${locked ? " on" : ""}`}
                title={locked ? t("解锁") : t("锁定")}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleLock(editor, obj);
                  onRefresh();
                }}
              >
                {locked ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="dse-layer-ico" src={typeIcon(obj)} alt="" />
              <span className="dse-layer-name" title={String((obj as FabricObject & { name?: string }).name ?? "")}>
                {String((obj as FabricObject & { name?: string }).name ?? obj.type ?? "图层")}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
