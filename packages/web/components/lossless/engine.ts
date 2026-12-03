/**
 * 无损改图的像素引擎：对齐、校色、差异识别、合成、画笔、PSD 导出。
 *
 * 这里的函数都不碰 DOM 事件，只吃 ImageData / 位图，方便单独推演与复用。
 * 参考实现的思路：先把 AI 图按梯度匹配对齐到原图（AI 改图常整体偏移几像素），
 * 再估算整体偏色（中位数），最后按差异生成蒙版，只在蒙版覆盖处取 AI 像素。
 */

export type RGB = [number, number, number];

/** 明确底层是 ArrayBuffer 的字节数组（TS 5.7 起 Uint8Array 带泛型，BlobPart 只认 ArrayBuffer 版） */
type Bytes = Uint8Array<ArrayBuffer>;

export type ColorParams = {
  auto: boolean;
  strength: number;
  r: number;
  g: number;
  b: number;
};

export type DetectParams = {
  threshold: number;
  expand: number;
  feather: number;
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function makeCtx(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("当前浏览器不支持 Canvas 2D");
  return ctx;
}

/** 有效偏色：自动估算的偏移量按强度缩放，再叠加手动微调 */
export function colorDelta(c: ColorParams, delta: RGB): RGB {
  const s = c.auto ? c.strength / 100 : 0;
  return [Math.round(delta[0] * s) + c.r, Math.round(delta[1] * s) + c.g, Math.round(delta[2] * s) + c.b];
}

/* ---------------- 灰度图（用于梯度匹配） ---------------- */
function grayOf(bitmap: ImageBitmap, w: number, h: number): Float32Array {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = makeCtx(c);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const pix = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let p = 0; p < g.length; p++) {
    const k = p * 4;
    g[p] = ((0.299 * pix[k] + 0.587 * pix[k + 1] + 0.114 * pix[k + 2]) * pix[k + 3]) / 255;
  }
  return g;
}

/**
 * 自动平移：低分辨率上用图像梯度做粗搜索，够有把握再回原分辨率细化。
 * 返回 [dx, dy]（把 AI 图整体平移多少像素才与原图对齐）。
 */
export function autoShift(
  a: ImageBitmap,
  b: ImageBitmap,
  W: number,
  H: number,
  A: ImageData,
  scratch: CanvasRenderingContext2D,
): [number, number] {
  const f = Math.min(1, 260 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * f));
  const h = Math.max(1, Math.round(H * f));
  if (w < 12 || h < 12) return [0, 0];

  const ga = grayOf(a, w, h);
  const gb = grayOf(b, w, h);
  const points: [number, number, number, number][] = [];
  const stride = Math.max(1, Math.ceil(Math.sqrt((w * h) / 1500)));
  const mx = Math.min(36, Math.round(w * 0.12));
  const my = Math.min(36, Math.round(h * 0.12));
  for (let y = 1; y < h - 1; y += stride) {
    for (let x = 1; x < w - 1; x += stride) {
      const p = y * w + x;
      const gx = ga[p + 1] - ga[p - 1];
      const gy = ga[p + w] - ga[p - w];
      if (Math.abs(gx) + Math.abs(gy) > 10) points.push([x, y, gx, gy]);
    }
  }
  if (points.length < 12) return [0, 0];

  const score = (x: number, y: number) => {
    let sum = 0;
    let n = 0;
    for (const [u, v, gx, gy] of points) {
      const xx = u - x;
      const yy = v - y;
      if (xx < 1 || xx >= w - 1 || yy < 1 || yy >= h - 1) continue;
      const p = yy * w + xx;
      sum += Math.min(95, Math.abs(gx - gb[p + 1] + gb[p - 1]) + Math.abs(gy - gb[p + w] + gb[p - w]));
      n++;
    }
    return n < points.length * 0.66
      ? Infinity
      : sum / n + 12 * (1 - n / points.length) + 0.05 * (Math.abs(x) + Math.abs(y));
  };

  const baseline = score(0, 0);
  const rankings: [number, number, number][] = [];
  for (let y = -my; y <= my; y++) for (let x = -mx; x <= mx; x++) rankings.push([score(x, y), x, y]);
  rankings.sort((p, q) => p[0] - q[0]);
  const [best, bx, by] = rankings[0];
  const confident = best < baseline * 0.84 && baseline - best >= 2;
  const x0 = confident ? Math.round((bx * W) / w) : 0;
  const y0 = confident ? Math.round((by * H) / h) : 0;
  if (w === W && h === H) return [x0, y0];

  // 原分辨率细化：用原图的梯度采样点，在粗结果附近逐像素搜索
  scratch.clearRect(0, 0, W, H);
  scratch.drawImage(b, 0, 0, W, H);
  const aa = A.data;
  const bb = scratch.getImageData(0, 0, W, H).data;
  const samples: [number, number, number, number][] = [];
  const d = Math.max(1, Math.round(1.4 / f));
  const step = Math.max(d, Math.floor(Math.sqrt((W * H) / 5500)));
  const lum = (p: number, data: Uint8ClampedArray) => {
    const k = p * 4;
    return ((0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2]) * data[k + 3]) / 255;
  };
  for (let y = d; y < H - d; y += step) {
    for (let x = d; x < W - d; x += step) {
      const p = y * W + x;
      const gx = lum(p + d, aa) - lum(p - d, aa);
      const gy = lum(p + d * W, aa) - lum(p - d * W, aa);
      if (Math.abs(gx) + Math.abs(gy) > 12) samples.push([x, y, gx, gy]);
    }
  }
  if (samples.length < 20) return [x0, y0];

  const fine = (x: number, y: number) => {
    let sum = 0;
    let n = 0;
    for (const [u, v, gx, gy] of samples) {
      const xx = u - x;
      const yy = v - y;
      if (xx < d || xx >= W - d || yy < d || yy >= H - d) continue;
      const p = yy * W + xx;
      sum += Math.min(
        95,
        Math.abs(gx - lum(p + d, bb) + lum(p - d, bb)) + Math.abs(gy - lum(p + d * W, bb) + lum(p - d * W, bb)),
      );
      n++;
    }
    return n < samples.length * 0.66 ? Infinity : sum / n + 12 * (1 - n / samples.length) + 0.01 * (Math.abs(x) + Math.abs(y));
  };

  const zero = fine(0, 0);
  const r = Math.ceil(1.7 / f);
  const hop = Math.max(1, Math.floor(r / 3));
  let fx = 0;
  let fy = 0;
  let top = zero;
  const improve = (x: number, y: number) => {
    const s = fine(x, y);
    if (s < top) {
      top = s;
      fx = x;
      fy = y;
    }
  };
  const candidates: [number, number][] = [[0, 0]];
  for (const [, x, y] of rankings) {
    const u = Math.round((x * W) / w);
    const v = Math.round((y * H) / h);
    if (candidates.every(([i, j]) => Math.max(Math.abs(i - u), Math.abs(j - v)) > r)) candidates.push([u, v]);
    if (candidates.length === 6) break;
  }
  for (const [u, v] of candidates) {
    for (let y = v - r; y <= v + r; y += hop) for (let x = u - r; x <= u + r; x += hop) improve(x, y);
  }
  const xf = fx;
  const yf = fy;
  for (let y = yf - hop; y <= yf + hop; y++) for (let x = xf - hop; x <= xf + hop; x++) improve(x, y);
  return top < zero * 0.88 && zero - top > 1.5 ? [fx, fy] : [0, 0];
}

/** 估算整体偏色：在「没改过」的像素上取 (原图 - AI图) 的中位数，逐通道 */
export function estimateColor(
  A: ImageData,
  B: ImageData,
  mask: Uint8Array,
  W: number,
  H: number,
  onlyUnchanged: boolean,
): RGB | null {
  const hist: Uint32Array[] = [new Uint32Array(511), new Uint32Array(511), new Uint32Array(511)];
  const step = Math.max(1, Math.ceil(Math.sqrt((W * H) / 65000)));
  const a = A.data;
  const b = B.data;
  let n = 0;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      const p = y * W + x;
      const k = p * 4;
      if ((onlyUnchanged && mask[p] > 16) || a[k + 3] < 240 || b[k + 3] < 240) continue;
      n++;
      for (let q = 0; q < 3; q++) hist[q][a[k + q] - b[k + q] + 255]++;
    }
  }
  if (!n) return null;
  return hist.map((ch) => {
    let total = 0;
    for (let j = 0; j < 511; j++) {
      total += ch[j];
      if (total >= n / 2) return clamp(j - 255, -100, 100);
    }
    return 0;
  }) as RGB;
}

/* ---------------- 蒙版：差异 + 边缘软化 ---------------- */

/** 二值蒙版扩张（行列两趟，O(W·H)） */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): Bytes {
  if (r <= 0) return mask as Bytes;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -1e9;
    for (let x = 0; x < w; x++) {
      if (mask[row + x]) last = x;
      if (x - last <= r) tmp[row + x] = 255;
    }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (mask[row + x]) last = x;
      if (last - x <= r) tmp[row + x] = 255;
    }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) {
      const i = y * w + x;
      if (tmp[i]) last = y;
      if (y - last <= r) out[i] = 255;
    }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) {
      const i = y * w + x;
      if (tmp[i]) last = y;
      if (last - y <= r) out[i] = 255;
    }
  }
  return out;
}

/** 盒式模糊（可分离），用于羽化蒙版边缘 */
export function featherMask(mask: Uint8Array, w: number, h: number, r: number): Bytes {
  if (r <= 0) return mask as Bytes;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const win = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += mask[row + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      sum += mask[row + Math.min(w - 1, x + r + 1)] - mask[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/**
 * 识别改动：逐像素差异 → 二值 → 邻域软化（改动区内实心，边缘一圈半透明）。
 * 只有 AI 图覆盖到的区域参与识别，平移后露出的边缘保持原样。
 */
export function detectMask(
  A: ImageData,
  B: ImageData,
  W: number,
  H: number,
  dx: number,
  dy: number,
  p: DetectParams,
  c: RGB,
): Uint8Array {
  const a = A.data;
  const b = B.data;
  const raw = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0, q = y * W; x < W; x++, q++) {
      if (x < dx || y < dy || x >= dx + W || y >= dy + H) continue;
      const k = q * 4;
      const strength = Math.min(a[k + 3], b[k + 3]) / 255;
      let diff = Math.abs(a[k + 3] - b[k + 3]);
      for (let ch = 0; ch < 3; ch++) {
        diff = Math.max(diff, strength * Math.abs(a[k + ch] - clamp(b[k + ch] + c[ch], 0, 255)));
      }
      if (diff >= p.threshold) raw[q] = 255;
    }
  }
  let next: Bytes = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0, q = y * W; x < W; x++, q++) {
      if (x < dx || y < dy || x >= dx + W || y >= dy + H) continue;
      const count =
        (x > 0 && raw[q - 1] ? 1 : 0) +
        (x + 1 < W && raw[q + 1] ? 1 : 0) +
        (y > 0 && raw[q - W] ? 1 : 0) +
        (y + 1 < H && raw[q + W] ? 1 : 0);
      if (raw[q]) next[q] = count ? 255 : 190;
      else if (count >= 3) next[q] = 180;
      else if (count >= 2) next[q] = 70;
    }
  }
  if (p.expand > 0) next = dilate(next, W, H, p.expand);
  if (p.feather > 0) next = featherMask(next, W, H, p.feather);
  return next;
}

/* ---------------- 合成 ---------------- */

export function composite(
  out: ImageData,
  A: ImageData,
  B: ImageData,
  mask: Uint8Array,
  W: number,
  H: number,
  dx: number,
  dy: number,
  c: RGB,
  showMask: boolean,
  x0 = 0,
  y0 = 0,
  rw = W,
  rh = H,
) {
  const a = A.data;
  const b = B.data;
  const d = out.data;
  const x1 = x0 + rw;
  const y1 = y0 + rh;
  for (let y = y0; y < y1; y++) {
    for (let x = x0, q = y * W + x0; x < x1; x++, q++) {
      const k = q * 4;
      const m = mask[q];
      if (!m || x < dx || y < dy || x >= dx + W || y >= dy + H) {
        d[k] = a[k];
        d[k + 1] = a[k + 1];
        d[k + 2] = a[k + 2];
        d[k + 3] = a[k + 3];
        continue;
      }
      if (showMask) {
        const t = (m * 0.58) / 255;
        d[k] = a[k] * (1 - t) + 176 * t;
        d[k + 1] = a[k + 1] * (1 - t) + 57 * t;
        d[k + 2] = a[k + 2] * (1 - t) + 42 * t;
        d[k + 3] = Math.max(a[k + 3], m);
        continue;
      }
      const t = m / 255;
      const aa = a[k + 3] * (1 - t);
      const ba = b[k + 3] * t;
      const alpha = aa + ba;
      for (let ch = 0; ch < 3; ch++) {
        d[k + ch] = alpha ? (a[k + ch] * aa + clamp(b[k + ch] + c[ch], 0, 255) * ba) / alpha : 0;
      }
      d[k + 3] = alpha;
    }
  }
}

/* ---------------- 画笔 ---------------- */

/** 在蒙版上盖一笔（涂改 / 擦回），返回这一笔是否真的改动了蒙版 */
export function stampMask(
  mask: Uint8Array,
  W: number,
  H: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  radius: number,
  softness: number,
  restore: boolean,
): boolean {
  const inner = radius * (1 - softness);
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(W, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(H, Math.ceil(cy + radius));
  if (x0 >= x1 || y0 >= y1) return false;
  let changed = false;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (x < dx || y < dy || x >= dx + W || y >= dy + H) continue;
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist >= radius) continue;
      const v = Math.min(255, Math.round((255 * (radius - dist)) / Math.max(0.001, radius - inner)));
      const p = y * W + x;
      const next = restore ? Math.min(mask[p], 255 - v) : Math.max(mask[p], v);
      if (next !== mask[p]) {
        mask[p] = next;
        changed = true;
      }
    }
  }
  return changed;
}

/* ---------------- 分层 PSD 导出 ---------------- */

const ascii = (s: string): Bytes => Uint8Array.from(s, (x) => x.charCodeAt(0));

function words(...xs: [number, number][]): Bytes {
  const a = new Uint8Array(xs.reduce((n, x) => n + x[0], 0));
  const view = new DataView(a.buffer);
  let p = 0;
  for (const [size, v] of xs) {
    if (size === 1) view.setUint8(p, v);
    else if (size === 2) view.setUint16(p, v);
    else view.setUint32(p, v);
    p += size;
  }
  return a;
}

/**
 * 生成分层 PSD（v1 / 8bit / RGB / 未压缩平面通道）：
 * 原图层、AI 图层（带图层蒙版）、合成层（原图有透明时额外加一层）。
 */
export function buildPsd(
  W: number,
  H: number,
  A: ImageData,
  B: ImageData,
  out: ImageData,
  mask: Uint8Array,
  c: RGB,
  dx: number,
  dy: number,
): Blob {
  const n = W * H;
  const a = A.data;
  const b = B.data;
  const merged = out.data;
  const rect = words([4, 0], [4, 0], [4, H], [4, W]);
  const covered = (x: number, y: number) => x >= dx && y >= dy && x < dx + W && y < dy + H;

  let transparent = false;
  for (let p = 0; p < n; p++) {
    if (a[p * 4 + 3] !== 255 || (mask[p] && covered(p % W, Math.floor(p / W)) && b[p * 4 + 3] !== 255)) {
      transparent = true;
      break;
    }
  }

  type Layer = [string, Uint8ClampedArray, boolean, boolean, boolean];
  const layers: Layer[] = transparent
    ? [
        ["Original", a, true, false, false],
        ["AI Edit", b, true, true, false],
        ["Composite", merged, false, false, false],
      ]
    : [
        ["Original", a, false, false, false],
        ["AI Edit", b, false, true, true],
      ];

  const zero: Bytes = new Uint8Array(2);
  const records: Blob[] = [];
  const data: Bytes[] = [];
  for (const [label, pix, hidden, corrected, userMask] of layers) {
    const ids = userMask ? [-1, 0, 1, 2, -2] : [-1, 0, 1, 2];
    const pascal = new Uint8Array(Math.ceil((label.length + 1) / 4) * 4);
    pascal[0] = label.length;
    pascal.set(ascii(label), 1);
    const maskData = userMask ? new Blob([words([4, 20]), rect, new Uint8Array(4)]) : new Blob([words([4, 0])]);
    records.push(
      new Blob([
        rect,
        words([2, ids.length]),
        ...ids.map((id) => words([2, id], [4, n + 2])),
        ascii("8BIMnorm"),
        words([1, 255], [1, 0], [1, hidden ? 2 : 0], [1, 0], [4, maskData.size + 4 + pascal.length]),
        maskData,
        words([4, 0]),
        pascal,
      ]),
    );
    for (const id of ids) {
      const plane = new Uint8Array(n);
      for (let p = 0; p < n; p++) {
        if (id === -2) plane[p] = covered(p % W, Math.floor(p / W)) ? mask[p] : 0;
        else if (id === -1) plane[p] = userMask ? 255 : pix[p * 4 + 3];
        else plane[p] = corrected ? clamp(pix[p * 4 + id] + c[id], 0, 255) : pix[p * 4 + id];
      }
      data.push(zero, plane);
    }
  }

  const layerInfo = new Blob([words([2, transparent ? -layers.length : layers.length]), ...records, ...data]);
  const pad = layerInfo.size % 2;
  const total = 4 + layerInfo.size + pad + 4;
  const resultPlanes: Bytes[] = [];
  for (let q = 0; q < (transparent ? 4 : 3); q++) {
    const arr = new Uint8Array(n);
    for (let p = 0; p < n; p++) arr[p] = merged[p * 4 + q];
    resultPlanes.push(arr);
  }
  return new Blob(
    [
      ascii("8BPS"),
      words([2, 1]),
      new Uint8Array(6),
      words([2, transparent ? 4 : 3], [4, H], [4, W], [2, 8], [2, 3], [4, 0], [4, 0], [4, total], [4, layerInfo.size + pad]),
      layerInfo,
      new Uint8Array(pad),
      words([4, 0], [2, 0]),
      ...resultPlanes,
    ],
    { type: "image/vnd.adobe.photoshop" },
  );
}
