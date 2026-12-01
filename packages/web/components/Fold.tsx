"use client";

import type { ReactNode } from "react";
import { useState } from "react";

/**
 * 折叠块：默认收起，只在标题行露一行摘要。
 * 参数、提示词这类「不影响主流程、但偶尔要改」的内容都收在这里。
 */
export function Fold({
  title,
  summary,
  children,
  defaultOpen = false,
  openLabel = "展开",
  closeLabel = "收起",
  className,
}: {
  title: string;
  summary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  openLabel?: string;
  closeLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`fold${open ? " open" : ""}${className ? ` ${className}` : ""}`}>
      <button type="button" className="foldhead" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="foldcaret">{open ? "▾" : "▸"}</span>
        <span className="foldtitle">{title}</span>
        {summary ? <span className="foldsum">{summary}</span> : <span className="spacer" />}
        <span className="foldtoggle">{open ? closeLabel : openLabel}</span>
      </button>
      {open && <div className="foldbody">{children}</div>}
    </div>
  );
}
