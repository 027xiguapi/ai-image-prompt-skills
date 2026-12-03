/**
 * 示例 PSD：服务端即时生成，供 /demo/psd 演示「导入 → 编辑 → 导出交付包」。
 *
 * 不读磁盘、不联网；用 sharp 画图层，再用交付引擎写回分层 PSD。
 * 图层名故意用中文部位名，导入后能在图层列表里直接看到语义。
 */
import sharp from "sharp";
import { compositeLayers, writeLayeredPsd } from "@milktea/executor-local";
import type { LayerDoc, LayerNode } from "@milktea/kernel";

const WIDTH = 960;
const HEIGHT = 640;

async function raster(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function svg(width: number, height: number, body: string): string {
  return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

export async function buildDemoPsd(): Promise<{ buffer: Buffer; doc: LayerDoc }> {
  const background = await raster(
    svg(
      WIDTH,
      HEIGHT,
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#f7f1e8"/><stop offset="1" stop-color="#e7d9c7"/>
      </linearGradient></defs>
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#g)"/>
      <circle cx="120" cy="560" r="220" fill="#ffffff" opacity="0.18"/>`,
    ),
  );

  const panel = await raster(
    svg(
      820,
      500,
      `<rect x="1" y="1" width="818" height="498" rx="28" fill="#fffdf8" stroke="#e4d7c5" stroke-width="2"/>
       <rect x="34" y="34" width="752" height="2" fill="#f0e6d8"/>`,
    ),
  );

  const accent = await raster(
    svg(
      180,
      180,
      `<circle cx="90" cy="90" r="84" fill="#b0392a"/>
       <circle cx="90" cy="90" r="54" fill="#f4c95d"/>
       <circle cx="72" cy="72" r="18" fill="#fffdf8" opacity="0.55"/>`,
    ),
  );

  const badge = await raster(
    svg(132, 44, `<rect width="132" height="44" rx="22" fill="#2a2320"/><text x="66" y="29" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="18" font-weight="700" fill="#fffdf8">PSD</text>`),
  );

  const title = await raster(
    svg(
      620,
      82,
      `<text x="0" y="62" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="58" font-weight="700" fill="#2a2320">Layered Delivery</text>`,
    ),
  );

  const subtitle = await raster(
    svg(
      640,
      46,
      `<text x="0" y="33" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="27" fill="#6b5b4a">Import PSD · Edit layers · Export package</text>`,
    ),
  );

  const footer = await raster(
    svg(
      420,
      32,
      `<text x="0" y="23" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="19" fill="#8b7f72">MilkTea · layered-deliver</text>`,
    ),
  );

  const make = (id: string, role: LayerNode["role"], name: string, kind: LayerNode["kind"], z: number, x: number, y: number, width: number, height: number): LayerNode => ({
    id,
    role,
    name,
    kind,
    visible: true,
    opacity: 1,
    z,
    bounds: { x, y, width, height },
  });

  const layers: LayerNode[] = [
    make("bg", "background", "背景", "image", 0, 0, 0, WIDTH, HEIGHT),
    make("card", "base", "卡片", "image", 1, 70, 70, 820, 500),
    make("accent", "subject", "主体圆形", "image", 2, 700, 120, 180, 180),
    make("badge", "shape", "PSD 标签", "image", 3, 130, 360, 132, 44),
    make("title", "text", "主标题", "image", 4, 130, 180, 620, 82),
    make("subtitle", "text", "副标题", "image", 5, 130, 275, 640, 46),
    make("footer", "text", "页脚", "image", 6, 130, 450, 420, 32),
  ];

  const doc: LayerDoc = {
    version: 1,
    id: "demo-psd",
    name: "PSD 分层演示",
    width: WIDTH,
    height: HEIGHT,
    background: "#f5f0e8",
    layers,
    meta: {
      source: "template",
      fidelity: "exact",
      createdAt: new Date().toISOString(),
      generator: "milktea-demo",
    },
  };

  const rasters = new Map<string, Uint8Array>([
    ["bg", background],
    ["card", panel],
    ["accent", accent],
    ["badge", badge],
    ["title", title],
    ["subtitle", subtitle],
    ["footer", footer],
  ]);
  const offsets = new Map(layers.map((layer) => [layer.id, { left: layer.bounds.x, top: layer.bounds.y }]));

  const flat = await compositeLayers({
    width: WIDTH,
    height: HEIGHT,
    background: doc.background,
    layers: layers.map((layer) => ({
      data: rasters.get(layer.id) as Uint8Array,
      left: layer.bounds.x,
      top: layer.bounds.y,
    })),
  });

  const psd = await writeLayeredPsd(doc, { rasters, offsets, flat });
  return { buffer: psd.buffer, doc };
}
