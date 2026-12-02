"use client";

/**
 * 图库 / 首页共用的图片卡片：上面一张图，下面编号、标题、副信息、类型标签和操作行。
 *
 * 两个页面的差别只在「点卡片做什么」和「右下角有哪些按钮」，所以这两块都做成 props，
 * 卡片本身的骨架与样式（.fcard / .fshot / .fcap）只有这一份。
 */
import type { ReactNode } from "react";

export type MediaCardTagTone = "case" | "ref" | "mine" | "tpl";

export type MediaCardProps = {
  code: string;
  title: string;
  img?: string;
  /** 没有图时用自定义封面代替（模板卡用文字封面，避免借案例图造成重复） */
  cover?: ReactNode;
  /** 形如 "3:4"，决定图片框的宽高比；缺省按 1:1 */
  aspect?: string;
  /** 标题下方的副信息，如 "社媒卡 · 3:4" */
  meta?: string;
  tagLabel?: string;
  tagTone?: MediaCardTagTone;
  /** 卡片被选中（图库下方展开详情时高亮） */
  active?: boolean;
  /** 点整张卡片 */
  onCard?: () => void;
  /** 点图片；不给就和点卡片同一个动作 */
  onOpenImage?: () => void;
  /** 底部操作行（二次创作、放大、提示词、赞/藏等） */
  actions?: ReactNode;
};

/** 把 "3:4" 这类画幅换成 aspect-ratio 数值 */
export function ratioOf(aspect?: string): number {
  const [a, b] = String(aspect ?? "").split(":").map(Number);
  return a > 0 && b > 0 ? a / b : 1;
}

export function MediaCard({ code, title, img, cover, aspect, meta, tagLabel, tagTone, active, onCard, onOpenImage, actions }: MediaCardProps) {
  const zoomable = Boolean(img && !cover && onOpenImage);
  return (
    <article className={`fcard${active ? " on" : ""}`} onClick={onCard}>
      <div
        className={`fshot${zoomable ? " hasimg" : ""}`}
        style={{ aspectRatio: String(ratioOf(aspect)) }}
        onClick={
          zoomable
            ? (ev) => {
                ev.stopPropagation();
                onOpenImage?.();
              }
            : undefined
        }
      >
        {cover ?? (img ? <img src={img} alt={title} loading="lazy" /> : <span className="fph">无预览</span>)}
      </div>
      <div className="fcap">
        <div className="ftitle">
          <span className="fcode">{code}</span>
          <span className="fname" title={title}>
            {title}
          </span>
        </div>
        {(meta || tagLabel) && (
          <div className="fmeta">
            <span>{meta}</span>
            {tagLabel && <span className={`ftag${tagTone ? ` ${tagTone}` : ""}`}>{tagLabel}</span>}
          </div>
        )}
        {actions && <div className="cardacts">{actions}</div>}
      </div>
    </article>
  );
}
