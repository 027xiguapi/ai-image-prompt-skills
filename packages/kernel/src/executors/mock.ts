/**
 * Mock 执行器：不联网、不花钱，按媒体类型产出可看的 SVG 占位。
 *
 * 用途：单测、CI、演示、确认"编排结果到底长什么样"。
 * 生产链路必须用配置显式选择真实执行器。
 */
import type { Domain, ModelPayload } from "../types.ts";
import type { ExecutionResult, MediaExecutor, GeneratedAsset } from "./types.ts";

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function wrap(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (let i = 0; i < text.length && lines.length < maxLines; i += width) lines.push(text.slice(i, i + width));
  return lines;
}

function card(payload: ModelPayload, w: number, h: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="100%" height="100%" fill="#f7f6f2"/>
  <rect x="${w * 0.04}" y="${h * 0.04}" width="${w * 0.92}" height="${h * 0.92}" fill="none" stroke="#dcd8cf" stroke-width="2"/>
  <text x="${w * 0.06}" y="${h * 0.12}" font-size="${Math.round(w * 0.032)}" fill="#1c1c1e" font-weight="600">MediaForge · mock · ${payload.domain}</text>
  <text x="${w * 0.06}" y="${h * 0.17}" font-size="${Math.round(w * 0.02)}" fill="#8e8e93">${payload.meta.actionId} → ${payload.target} · ${(payload.meta.styleIds || []).join(",") || "no style"}</text>
  ${body}
</svg>`;
}

function imageBody(payload: ModelPayload, w: number, h: number): string {
  const lines = wrap(payload.positive, Math.max(20, Math.round(w / (w * 0.024))), 5);
  return lines
    .map((l, i) => `<text x="${w * 0.06}" y="${h * 0.30 + i * h * 0.055}" font-size="${Math.round(w * 0.022)}" fill="#3a3a3e">${esc(l)}</text>`)
    .join("");
}

function videoBody(payload: ModelPayload, w: number, h: number): string {
  const frames = 4;
  const fw = (w * 0.88) / frames - 12;
  const fh = h * 0.36;
  const items = Array.from({ length: frames }).map((_, i) => {
    const x = w * 0.06 + i * (fw + 12);
    return `<rect x="${x}" y="${h * 0.28}" width="${fw}" height="${fh}" fill="#eceae4" stroke="#cfcbc2" stroke-width="1.5"/>
    <text x="${x + 8}" y="${h * 0.28 + 22}" font-size="${Math.round(w * 0.014)}" fill="#8e8e93">frame ${i + 1}</text>`;
  });
  const params = payload.params as Record<string, unknown>;
  return `${items.join("")}
  <text x="${w * 0.06}" y="${h * 0.72}" font-size="${Math.round(w * 0.02)}" fill="#3a3a3e">${esc(payload.positive.slice(0, 90))}</text>
  <text x="${w * 0.06}" y="${h * 0.80}" font-size="${Math.round(w * 0.017)}" fill="#8e8e93">duration ${params.durationSec ?? "-"}s · fps ${params.fps ?? "-"} · ${params.ratio ?? ""}</text>`;
}

function audioBody(payload: ModelPayload, w: number, h: number): string {
  const params = payload.params as Record<string, unknown>;
  const bars: string[] = [];
  const count = 60;
  const bw = (w * 0.88) / count;
  for (let i = 0; i < count; i++) {
    const amp = (Math.sin(i * 0.7) + Math.sin(i * 0.23) * 0.6 + 1.2) / 2.4;
    const bh = Math.max(3, amp * h * 0.22);
    bars.push(`<rect x="${w * 0.06 + i * bw}" y="${h * 0.42 - bh / 2}" width="${Math.max(1, bw - 3)}" height="${bh}" fill="#9a958b"/>`);
  }
  return `${bars.join("")}
  <text x="${w * 0.06}" y="${h * 0.62}" font-size="${Math.round(w * 0.02)}" fill="#3a3a3e">${esc(payload.positive.slice(0, 90))}</text>
  <text x="${w * 0.06}" y="${h * 0.70}" font-size="${Math.round(w * 0.017)}" fill="#8e8e93">voice ${(payload.meta.styleIds || []).join(",") || "-"} · ${params.sampleRate ?? "-"}Hz · ${params.durationSec ?? "-"}s</text>`;
}

export class MockExecutor implements MediaExecutor {
  id = "mock";

  accepts(_domain: Domain, _target: string): boolean {
    return true;
  }

  async execute(payload: ModelPayload): Promise<ExecutionResult> {
    const started = Date.now();
    const seed = Math.floor(Math.random() * 1_000_000);
    const w = Number(payload.params.width ?? 1024);
    const h = Number(payload.params.height ?? (payload.domain === "video" ? 576 : 1024));

    let body: string;
    if (payload.domain === "video") body = videoBody(payload, w, h);
    else if (payload.domain === "audio") body = audioBody(payload, w, h);
    else body = imageBody(payload, w, h);

    const asset: GeneratedAsset = { media: payload.domain, svg: card(payload, w, h, body), mime: "image/svg+xml" };
    return { executor: this.id, assets: [asset], latencyMs: Date.now() - started, raw: { seed, note: "mock, no network" } };
  }
}
