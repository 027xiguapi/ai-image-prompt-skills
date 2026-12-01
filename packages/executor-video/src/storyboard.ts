/**
 * 分镜解析：一份讲解稿 → 一串场景。
 *
 * 支持两种输入：
 *   1. Markdown（推荐，模型好写、人也好看）—— 见 references/storyboard.md 的语法
 *   2. JSON（程序化生成）—— { title, style, voice, scenes: [...] }
 *
 * 解析只做结构转换，不做审美判断；写得好不好由写稿的人负责。
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

export type SceneKind = "title" | "point" | "formula" | "compare" | "steps" | "quote" | "end" | "islands";

/** 镜头运动：只做不改变构图语义的轻微推拉摇，避免"逐句贴卡"的死板 */
export type CameraKind = "static" | "push" | "pull" | "pan-left" | "pan-right";

/** 页与页之间的接缝：默认淡入，相邻同版式优先用擦除，避免连续硬切 */
export type TransitionKind = "cut" | "fade" | "wipe" | "slide" | "zoom";

export interface SceneColumn {
  title: string;
  items: string[];
}

export interface Scene {
  id: string;
  kind: SceneKind;
  title?: string;
  /** 这一页的口播，逐字进 TTS 与字幕 */
  narration: string;
  bullets?: string[];
  formula?: string;
  steps?: string[];
  left?: SceneColumn;
  right?: SceneColumn;
  note?: string;
  /** 本页镜头；不写则按版式给默认值 */
  camera?: CameraKind;
  /** 进入本页的转场；不写则用全片默认 */
  transition?: TransitionKind;
}

export interface Storyboard {
  title: string;
  styleId?: string;
  voice?: string;
  /** 全片默认镜头与转场 */
  camera?: CameraKind;
  transition?: TransitionKind;
  scenes: Scene[];
  /** 解析来源，排错时打日志用 */
  source: string;
}

const KINDS: SceneKind[] = ["title", "point", "formula", "compare", "steps", "quote", "end", "islands"];
const CAMERAS: CameraKind[] = ["static", "push", "pull", "pan-left", "pan-right"];
const TRANSITIONS: TransitionKind[] = ["cut", "fade", "wipe", "slide", "zoom"];

export function normalizeCamera(value: unknown): CameraKind | undefined {
  const v = String(value ?? "").trim().toLowerCase();
  if (!v) return undefined;
  if (v === "推" || v === "推近" || v === "push-in" || v === "pushin") return "push";
  if (v === "拉" || v === "拉远" || v === "pull-out" || v === "pullout") return "pull";
  if (v === "左摇" || v === "左移" || v === "pan-left" || v === "panleft") return "pan-left";
  if (v === "右摇" || v === "右移" || v === "pan-right" || v === "panright") return "pan-right";
  if (v === "静" || v === "固定" || v === "static" || v === "none") return "static";
  return CAMERAS.includes(v as CameraKind) ? (v as CameraKind) : undefined;
}

export function normalizeTransition(value: unknown): TransitionKind | undefined {
  const v = String(value ?? "").trim().toLowerCase();
  if (!v) return undefined;
  if (v === "切" || v === "硬切" || v === "cut") return "cut";
  if (v === "淡入" || v === "淡" || v === "fade") return "fade";
  if (v === "擦除" || v === "wipe") return "wipe";
  if (v === "滑入" || v === "slide") return "slide";
  if (v === "推镜" || v === "zoom") return "zoom";
  return TRANSITIONS.includes(v as TransitionKind) ? (v as TransitionKind) : undefined;
}

/** 按版式给镜头默认值：标题推近、收尾拉远、其余固定，整片有起伏但不喧宾夺主 */
export function defaultCamera(kind: SceneKind): CameraKind {
  switch (kind) {
    case "title":
    case "formula":
      return "push";
    case "quote":
    case "end":
      return "pull";
    case "steps":
      return "pan-right";
    default:
      return "static";
  }
}

/** 把全片默认值与逐页默认值落到每一页上，渲染层只认具体值 */
export function resolveMotion(board: Storyboard): Storyboard {
  return {
    ...board,
    scenes: board.scenes.map((scene) => ({
      ...scene,
      camera: scene.camera ?? board.camera ?? defaultCamera(scene.kind),
      transition: scene.transition ?? board.transition ?? "fade",
    })),
  };
}

function asKind(value: string | undefined, fallback: SceneKind): SceneKind {
  const v = (value ?? "").trim().toLowerCase() as SceneKind;
  return KINDS.includes(v) ? v : fallback;
}

function splitItems(text: string): string[] {
  return text
    .split(/\s*[|｜]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseColumn(text: string): SceneColumn {
  const idx = text.search(/[:：]/);
  if (idx < 0) return { title: "", items: text.split(/[,，、]/).map((s) => s.trim()).filter(Boolean) };
  return {
    title: text.slice(0, idx).trim(),
    items: text
      .slice(idx + 1)
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** 从正文特征反推版式，省得每页都手写 kind */
function inferKind(scene: Scene, index: number): SceneKind {
  if (scene.formula) return "formula";
  if (scene.steps && scene.steps.length > 0) return "steps";
  if (scene.left || scene.right) return "compare";
  if (index === 0 && !scene.bullets) return "title";
  return "point";
}

function normalizeScene(raw: Record<string, unknown>, index: number): Scene {
  const scene: Scene = {
    id: String(raw.id ?? `p${String(index + 1).padStart(2, "0")}`),
    kind: asKind(raw.kind as string, "point"),
    title: typeof raw.title === "string" ? raw.title.trim() : undefined,
    narration: String(raw.narration ?? raw.text ?? raw.voice ?? "").trim(),
  };
  if (Array.isArray(raw.bullets)) scene.bullets = raw.bullets.map((b) => String(b).trim()).filter(Boolean);
  if (typeof raw.formula === "string") scene.formula = raw.formula.trim();
  if (Array.isArray(raw.steps)) scene.steps = raw.steps.map((s) => String(s).trim()).filter(Boolean);
  else if (typeof raw.steps === "string") scene.steps = splitItems(raw.steps);
  if (raw.left) scene.left = typeof raw.left === "string" ? parseColumn(raw.left) : (raw.left as SceneColumn);
  if (raw.right) scene.right = typeof raw.right === "string" ? parseColumn(raw.right) : (raw.right as SceneColumn);
  if (typeof raw.note === "string") scene.note = raw.note.trim();
  const camera = normalizeCamera(raw.camera);
  if (camera) scene.camera = camera;
  const transition = normalizeTransition(raw.transition);
  if (transition) scene.transition = transition;
  scene.kind = asKind(raw.kind as string, inferKind(scene, index));
  return scene;
}

export function parseJson(raw: string, source: string): Storyboard {
  const data = JSON.parse(raw) as Record<string, unknown> | unknown[];
  const root = Array.isArray(data) ? { scenes: data } : data;
  const list = (root.scenes ?? root.pages ?? []) as Array<Record<string, unknown>>;
  const scenes = list.map((item, i) => normalizeScene(item, i));
  return {
    title: String(root.title ?? scenes[0]?.title ?? "白板讲解"),
    styleId: typeof root.style === "string" ? root.style : undefined,
    voice: typeof root.voice === "string" ? root.voice : undefined,
    camera: normalizeCamera(root.camera),
    transition: normalizeTransition(root.transition),
    scenes,
    source,
  };
}

function parseFrontmatter(lines: string[]): { meta: Record<string, string>; rest: string[] } {
  if (lines[0]?.trim() !== "---") return { meta: {}, rest: lines };
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (end < 0) return { meta: {}, rest: lines };
  const meta: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const m = line.match(/^([A-Za-z_-]+)\s*[:：]\s*(.+)$/);
    if (m) meta[m[1].toLowerCase()] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return { meta, rest: lines.slice(end + 1) };
}

/** Markdown：`## 标题｜kind` 分页，`>` 或 `narration:` 是口播，`- ` 是条目 */
export function parseMarkdown(raw: string, source = "inline"): Storyboard {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const { meta, rest } = parseFrontmatter(lines);

  let title = meta.title ?? "";
  const scenes: Scene[] = [];
  let current: Record<string, unknown> | null = null;
  let bullets: string[] = [];
  let narration: string[] = [];

  const flush = () => {
    if (!current) return;
    if (bullets.length > 0) current.bullets = [...bullets];
    if (narration.length > 0 && !current.narration) current.narration = narration.join("");
    else if (narration.length > 0) current.narration = `${current.narration}${narration.join("")}`;
    scenes.push(normalizeScene(current, scenes.length));
    current = null;
    bullets = [];
    narration = [];
  };

  for (const line of rest) {
    const trimmed = line.trim();
    if (/^#\s+/.test(trimmed) && !current) {
      title = title || trimmed.replace(/^#\s+/, "");
      continue;
    }
    const heading = trimmed.match(/^##\s+(.+)$/);
    if (heading) {
      flush();
      const text = heading[1].trim();
      const [head, kindRaw] = text.split(/\s*[｜|]\s*/);
      current = { title: head, kind: kindRaw };
      continue;
    }
    if (!current) {
      if (trimmed && !trimmed.startsWith("#")) {
        current = { title, kind: "title" };
      } else continue;
    }
    if (!trimmed) continue;
    if (trimmed.startsWith(">")) {
      narration.push(trimmed.replace(/^>\s?/, "").trim());
      continue;
    }
    if (/^[-*+]\s+/.test(trimmed)) {
      bullets.push(trimmed.replace(/^[-*+]\s+/, "").trim());
      continue;
    }
    const kv = trimmed.match(/^([A-Za-z_-]+)\s*[:：]\s*(.*)$/);
    if (kv) {
      const key = kv[1].toLowerCase();
      const value = kv[2].trim();
      if (key === "narration" || key === "text" || key === "voice" || key === "vo") narration.push(value);
      else if (key === "kind") current.kind = value;
      else if (key === "title") current.title = value;
      else if (key === "formula") current.formula = value;
      else if (key === "steps") current.steps = splitItems(value);
      else if (key === "left") current.left = parseColumn(value);
      else if (key === "right") current.right = parseColumn(value);
      else if (key === "note") current.note = value;
      else if (key === "camera") current.camera = value;
      else if (key === "transition") current.transition = value;
      continue;
    }
    narration.push(trimmed);
  }
  flush();

  return {
    title: title || scenes[0]?.title || "白板讲解",
    styleId: meta.style,
    voice: meta.voice,
    camera: normalizeCamera(meta.camera),
    transition: normalizeTransition(meta.transition),
    scenes,
    source,
  };
}

const SENTENCE_END = /[。！？!?；;\n]/;

/** 只有一段口播时，按句子切成多页，保证每页画得完、字幕不堆成墙 */
export function storyboardFromNarration(text: string, maxScenes = 8): Storyboard {
  const sentences = String(text ?? "")
    .split(SENTENCE_END)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (/[。！？!?]$/.test(s) ? s : `${s}。`))
    // 一句话超过 40 字就在逗号处再切，否则一页塞不下
    .flatMap((sentence) => {
      if ([...sentence].length <= 40) return [sentence];
      const parts: string[] = [];
      let buffer = "";
      for (const piece of sentence.split(/(?<=[，,、])/)) {
        if (buffer && [...buffer, ...piece].length > 34) {
          parts.push(buffer);
          buffer = piece;
        } else buffer += piece;
      }
      if (buffer) parts.push(buffer);
      return parts.map((p, i, arr) => (i === arr.length - 1 ? p : p.replace(/[，,、]$/, "。")));
    });
  const grouped: string[] = [];
  let buffer = "";
  for (const sentence of sentences) {
    if (buffer && buffer.length + sentence.length > 46) {
      grouped.push(buffer);
      buffer = sentence;
    } else buffer += sentence;
  }
  if (buffer) grouped.push(buffer);
  const limited = grouped.slice(0, maxScenes);
  return {
    title: limited[0]?.slice(0, 18) ?? "白板讲解",
    scenes: limited.map((narration, index) => ({
      id: `p${String(index + 1).padStart(2, "0")}`,
      kind: index === 0 ? "title" : "point",
      title: index === 0 ? limited[0].slice(0, 18).replace(/[。！？!?]$/, "") : undefined,
      narration,
    })),
    source: "narration",
  };
}

export async function loadStoryboard(scriptPath: string | undefined, narration: string | undefined): Promise<Storyboard> {
  if (scriptPath) {
    const path = isAbsolute(scriptPath) ? scriptPath : resolve(process.cwd(), scriptPath);
    if (!existsSync(path)) throw new Error(`分镜稿不存在: ${path}`);
    const raw = await readFile(path, "utf8");
    if (/\.json$/i.test(path)) return parseJson(raw, path);
    return parseMarkdown(raw, path);
  }
  if (narration && narration.trim()) return storyboardFromNarration(narration);
  throw new Error("没有分镜稿：用 --script 给 .md / .json，或把口播写在 | 之后");
}

/** 中文口播时长估算：每秒约 4.6 字，用来在没配音时排时间轴 */
export function estimateDuration(text: string, minSec = 2.2): number {
  const chars = [...String(text ?? "").replace(/\s/g, "")].length;
  return Math.max(minSec, chars / 4.6 + 0.9);
}

export type VideoMode = "single" | "islands" | "acts" | "program";

export function normalizeMode(value: unknown): VideoMode {
  const v = String(value ?? "").toLowerCase();
  if (v === "islands" || v === "island" || v === "双岛" || v === "双语义岛") return "islands";
  if (v === "acts" || v === "act" || v === "多幕" || v === "故事") return "acts";
  if (v === "program" || v === "程序" || v === "程序动画" || v === "cards" || v === "知识图形") return "program";
  return "single";
}

/**
 * 模式落到分镜上：
 *   islands —— 条目 ≥ 4 的普通页自动拆成左右两个语义岛（先画左，再画右，左边保留）
 *   acts    —— 不改结构，每页本来就是一幕，渲染层加幕号
 *   program / single —— 原样透传，交给渲染层
 */
export function applyMode(storyboard: Storyboard, mode: VideoMode): Storyboard {
  if (mode !== "islands") return storyboard;
  return {
    ...storyboard,
    scenes: storyboard.scenes.map((scene) => {
      if (scene.kind !== "point" || !scene.bullets || scene.bullets.length < 4) return scene;
      const half = Math.ceil(scene.bullets.length / 2);
      return {
        ...scene,
        kind: "islands",
        left: { title: "先看左边", items: scene.bullets.slice(0, half) },
        right: { title: "再看右边", items: scene.bullets.slice(half) },
        bullets: undefined,
      };
    }),
  };
}
