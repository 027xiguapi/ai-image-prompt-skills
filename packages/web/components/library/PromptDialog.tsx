"use client";

/**
 * 图片卡片的「提示词」弹框。
 *
 * 点击图片角上的按钮打开，一块放这条资产的提示词正文（可复制），
 * 一块放使用方法：能直接对 Agent 说的一句话、本地跑一遍的命令、以及下一步。
 */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useToast } from "@/components/Toast";

export type PromptDialogData = {
  code: string;
  title: string;
  kindLabel: string;
  /** 提示词正文；版式参考没有正文，留空 */
  prompt: string;
  actionId?: string;
  specId?: string;
  aspect?: string;
  onRemix?: () => void;
};

const COMPOSE = 'node "$HOME/.workbuddy-ai/skills/mediaforge-image/bin/compose.mjs" build';

/** 把正文压成一行并截断，避免命令块被换行撑爆 */
function oneLine(text: string, limit = 400): string {
  const flat = String(text ?? "").replace(/\s+/g, " ").replace(/"/g, "'").trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

export function PromptDialog({ data, onClose }: { data: PromptDialogData | null; onClose: () => void }) {
  const { toast, toastView } = useToast();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [data, onClose]);

  const say = useMemo(() => {
    if (!data) return "";
    const ask = data.kindLabel === "版式" ? "照这个版式的结构做一张" : "用这个模板做一张";
    return `${data.code} ${ask}，主题 / 产品换成：<写你的主题或产品>`;
  }, [data]);

  const cmd = useMemo(() => {
    if (!data) return "";
    const combo = `${data.actionId || "A-001"}${data.specId ? ` ${data.specId}` : ""}`;
    const body = oneLine(data.prompt) || oneLine(data.title, 40);
    return `${COMPOSE} "${combo} | ${body}"`;
  }, [data]);

  if (!data || !mounted) return null;

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label}已复制`);
    } catch {
      toast("复制失败：浏览器没给剪贴板权限，手动选中即可", true);
    }
  };

  return createPortal(
    <>
      <div className="modalback" onClick={onClose}>
        <div className="modal promptdlg" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${data.code} 提示词`}>
          <div className="pdhead">
            <div className="pdhead-main">
              <h2>
                <span className="fcode">{data.code}</span> {data.title}
              </h2>
              <div className="tagrow">
                <span className="chip">{data.kindLabel}</span>
                {data.actionId && <span className="chip">动作 {data.actionId}</span>}
                {data.specId && <span className="chip">规格 {data.specId}</span>}
                {data.aspect && <span className="chip">{data.aspect}</span>}
              </div>
            </div>
            <button className="pdclose" onClick={onClose} aria-label="关闭">
              ✕
            </button>
          </div>

          <div className="pdblock">
            <span className="pdlabel">提示词</span>
            <div className="pdbody">
              {data.prompt || "这条没有附正文，按标题和标签自己补主题即可；下面的组合与比例照样能用。"}
            </div>
            <div className="pdacts">
              <button className="actbtn primary" onClick={() => copy(data.prompt || say, "提示词")}>
                复制提示词
              </button>
              <button className="actbtn" onClick={() => copy(say, "一句话")}>
                复制可直接说的一句话
              </button>
            </div>
          </div>

          <div className="pdblock">
            <span className="pdlabel">怎么用</span>
            <ol className="pdsteps">
              <li>
                把上面那句发给 Agent（WorkBuddy / 豆包 / Codex 都行），编号不用自己拼，
                它会读这个编号的正文再转成动作与规格。
              </li>
              <li>
                想自己核对：跑下面这条命令，输出 <code>positive</code> / <code>negative</code> / <code>params</code>，
                参数就是模型请求体。
              </li>
              <li>接了 MCP 时 Agent 能直接出图；没接就只拿到请求体，这是正常的。</li>
            </ol>
            <div className="pdcmd">{cmd}</div>
            <div className="pdacts">
              <button className="actbtn" onClick={() => copy(cmd, "命令")}>
                复制命令
              </button>
              <span className="pdhint">Windows 用 PowerShell，macOS / Linux 用同一条也行</span>
            </div>
          </div>

          <div className="pdacts pdend">
            {data.onRemix && (
              <button className="actbtn primary" onClick={data.onRemix}>
                拿去二次创作
              </button>
            )}
            <button className="actbtn" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>
      </div>
      {toastView}
    </>,
    document.body,
  );
}
