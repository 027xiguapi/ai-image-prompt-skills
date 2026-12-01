/**
 * 配音：三条路，谁可用用谁。
 *
 *   edge-cli  本机装了 edge-tts（python -m edge_tts）就用它，免费、音色多，质量最好
 *   http      自建 / 云端 TTS（OpenAI 兼容 /audio/speech），用环境变量配置
 *   none      都没有就静音出片，字幕照旧——先看构图，别卡在配音上
 *
 * 执行器只负责"拿到一个音频文件"，不关心后端是谁。
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type TtsBackend = "edge-cli" | "http" | "none";

export interface TtsRequest {
  text: string;
  voice: string;
  rate: string;
  outPath: string;
  backend?: string;
}

export interface TtsResult {
  ok: boolean;
  backend: TtsBackend;
  error?: string;
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

function run(command: string, args: string[], timeoutMs = 60000): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout?.on("data", (d) => (stdout += String(d)));
    child.stderr?.on("data", (d) => (stderr += String(d)));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(err) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

const PYTHON_CANDIDATES = () => [process.env.MEDIAFORGE_PYTHON, "python", "python3", "py"].filter(Boolean) as string[];

let edgeProbe: Promise<string | undefined> | undefined;

/** 探测可用的 edge-tts：返回能跑通的 python 命令，没有则 undefined（结果缓存） */
export function detectEdgeTts(): Promise<string | undefined> {
  edgeProbe ??= (async () => {
    for (const python of PYTHON_CANDIDATES()) {
      const result = await run(python, ["-c", "import edge_tts, sys; sys.stdout.write('ok')"], 20000);
      if (result.code === 0 && result.stdout.includes("ok")) return python;
    }
    return undefined;
  })();
  return edgeProbe;
}

async function fileHasBytes(path: string): Promise<boolean> {
  try {
    const info = await stat(path);
    return info.size > 512;
  } catch {
    return false;
  }
}

async function synthEdge(python: string, req: TtsRequest): Promise<TtsResult> {
  const dir = await mkdtemp(join(tmpdir(), "mf-tts-"));
  const textFile = join(dir, "line.txt");
  await writeFile(textFile, req.text, "utf8");
  const args = ["-m", "edge_tts", "--voice", req.voice, "--file", textFile, "--write-media", req.outPath];
  if (req.rate && req.rate !== "+0%") args.push("--rate", req.rate);
  const result = await run(python, args, 90000);
  if (result.code === 0 && (await fileHasBytes(req.outPath))) return { ok: true, backend: "edge-cli" };
  return { ok: false, backend: "edge-cli", error: (result.stderr || result.stdout || "edge-tts 没有产出音频").slice(0, 300) };
}

async function synthHttp(req: TtsRequest): Promise<TtsResult> {
  const url = process.env.MEDIAFORGE_TTS_URL;
  if (!url) return { ok: false, backend: "http", error: "没有配置 MEDIAFORGE_TTS_URL" };
  const key = process.env.MEDIAFORGE_TTS_KEY;
  const model = process.env.MEDIAFORGE_TTS_MODEL ?? "tts-1";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({
        model,
        input: req.text,
        voice: process.env.MEDIAFORGE_TTS_VOICE ?? req.voice,
        response_format: "mp3",
      }),
    });
    if (!response.ok) return { ok: false, backend: "http", error: `TTS HTTP ${response.status}` };
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 512) return { ok: false, backend: "http", error: "TTS 返回内容过小" };
    await writeFile(req.outPath, buffer);
    return { ok: true, backend: "http" };
  } catch (e) {
    return { ok: false, backend: "http", error: String(e).slice(0, 300) };
  }
}

export async function synthesize(req: TtsRequest): Promise<TtsResult> {
  const backend = (req.backend ?? "auto").toLowerCase();
  if (backend === "none") return { ok: false, backend: "none", error: "按参数跳过配音" };

  if (backend === "http") return synthHttp(req);
  if (backend === "edge-cli" || backend === "edge") {
    const python = await detectEdgeTts();
    if (!python) return { ok: false, backend: "edge-cli", error: "本机没有 edge-tts" };
    return synthEdge(python, req);
  }

  const python = await detectEdgeTts();
  if (python) {
    const result = await synthEdge(python, req);
    if (result.ok) return result;
    const http = await synthHttp(req);
    return http.ok ? http : result;
  }
  const http = await synthHttp(req);
  if (http.ok) return http;
  return { ok: false, backend: "none", error: "没有可用的 TTS 后端（edge-tts / MEDIAFORGE_TTS_URL 都没有）" };
}

export async function readText(path: string): Promise<string> {
  return readFile(path, "utf8");
}
