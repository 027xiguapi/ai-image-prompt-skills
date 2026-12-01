/**
 * 转场：把上一页的最后一帧和下一页的起始帧叠成一张。
 *
 * 做法是 SVG 级合成（嵌套 <svg> + 裁剪/位移/透明度），不落地中间 PNG，
 * 所以转场帧和普通帧一样是「时间的纯函数」，仍然可并行、可跳帧。
 */
import type { TransitionKind } from "./storyboard.ts";

const INNER = /^[\s\S]*?<svg[^>]*>([\s\S]*)<\/svg>[\s\S]*$/i;

function inner(svg: string): string {
  const match = svg.match(INNER);
  return match ? match[1] : svg;
}

/**
 * 两层画面会各自带着 clipPath / gradient 的 id 进来，直接拼会互相覆盖
 * （同一页标题在两页里位置相同时最容易撞）。给每层的 id 加前缀，各用各的。
 */
function namespace(svg: string, prefix: string): string {
  const ids: string[] = [];
  for (const match of svg.matchAll(/\sid="([^"]+)"/g)) ids.push(match[1]);
  if (ids.length === 0) return svg;
  let out = svg.replace(/\sid="([^"]+)"/g, (_, id: string) => ` id="${prefix}${id}"`);
  // 长的先换，避免 url(#w1) 把 url(#w10) 截断
  for (const id of ids.sort((a, b) => b.length - a.length)) out = out.split(`url(#${id})`).join(`url(#${prefix}${id})`);
  return out;
}

function layer(svg: string, width: number, height: number, attrs: string, prefix: string): string {
  return `<svg x="0" y="0" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${attrs}>${namespace(inner(svg), prefix)}</svg>`;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/**
 * @param prev 上一页的最终画面
 * @param next 下一页的当前画面
 * @param t 转场进度 0..1（0 = 完全是上一页，1 = 完全是下一页）
 * @param background 底色，位移类转场露出的边角用它填，避免透明边
 */
export function composeTransition(
  prev: string,
  next: string,
  kind: TransitionKind,
  t: number,
  width: number,
  height: number,
  background = "#ffffff",
): string {
  const p = clamp01(t);
  if (kind === "cut" || p >= 1) return next;
  if (p <= 0) return prev;

  const e = easeInOut(p);
  const wrap = (body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="${width}" height="${height}" fill="${background}"/>${body}</svg>`;
  const prevLayer = (attrs: string) => layer(prev, width, height, attrs, "tp");
  const nextLayer = (attrs: string) => layer(next, width, height, attrs, "tn");

  switch (kind) {
    case "fade":
      return wrap(`${prevLayer(`opacity="${(1 - e).toFixed(3)}"`)}${nextLayer(`opacity="${e.toFixed(3)}"`)}`);

    case "wipe": {
      const clipId = `wipe${Math.round(p * 1000)}`;
      const edge = width * e;
      return wrap(
        `${prevLayer("")}<clipPath id="${clipId}"><rect x="0" y="0" width="${edge.toFixed(1)}" height="${height}"/></clipPath>` +
          `${nextLayer(`clip-path="url(#${clipId})"`)}` +
          `<rect x="${Math.max(0, edge - 3).toFixed(1)}" y="0" width="3" height="${height}" fill="${background}" opacity="${(0.45 * (1 - Math.abs(0.5 - p) * 2)).toFixed(2)}"/>`,
      );
    }

    case "slide": {
      // 两页同向、同速平移：上一页出左，下一页从右进，接缝始终贴合，中间不露底
      const gone = width * e;
      const incoming = width - gone;
      return wrap(`${prevLayer(`transform="translate(${(-gone).toFixed(1)} 0)"`)}${nextLayer(`transform="translate(${incoming.toFixed(1)} 0)"`)}`);
    }

    case "zoom": {
      const scale = 1.06 - 0.06 * e;
      const around = (k: number) =>
        `translate(${(width / 2).toFixed(1)} ${(height / 2).toFixed(1)}) scale(${k.toFixed(4)}) translate(${(-width / 2).toFixed(1)} ${(-height / 2).toFixed(1)})`;
      return wrap(
        `${prevLayer(`opacity="${(1 - e).toFixed(3)}" transform="${around(1 + 0.03 * e)}"`)}` +
          `${nextLayer(`opacity="${e.toFixed(3)}" transform="${around(scale)}"`)}`,
      );
    }

    default:
      return next;
  }
}
