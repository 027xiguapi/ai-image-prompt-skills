/**
 * 合成 Relight 视频音轨（可复现，无外部素材依赖）：
 *   - click.wav   鼠标点击声：每次画面切换触发
 *   - bgm.wav     背景音乐：低频 pad + 规律 kick + hi-hat，贴近参考视频的电子氛围
 *
 * 输出为 48kHz / 16bit / 立体声 WAV，交给 Remotion 的 <Audio> 使用。
 * 用 node 直接写 PCM，避免依赖 ffmpeg 滤镜表达式在不同版本上的差异。
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SR = 48000;
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "..", "public", "audio");
mkdirSync(outDir, { recursive: true });

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const env = (t, attack, decay) => {
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / decay);
};

function writeWav(file, samplesL, samplesR) {
  const n = samplesL.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // stereo
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE((clamp(samplesL[i], -1, 1) * 32767) | 0, 44 + i * 4);
    buf.writeInt16LE((clamp(samplesR[i], -1, 1) * 32767) | 0, 46 + i * 4);
  }
  writeFileSync(file, buf);
  console.log(`[audio] ${path.basename(file)} ${(n / SR).toFixed(2)}s ${(buf.length / 1024 / 1024).toFixed(2)}MB`);
}

/* ---------- 鼠标点击声：两个瞬态（机械微动开关的 down/up） ---------- */
function makeClick() {
  const dur = 0.085;
  const n = Math.floor(SR * dur);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    // 主点击 0ms，回弹 16ms
    const a = env(t, 0.0008, 0.006) * Math.sin(2 * Math.PI * 2100 * t);
    const tb = t - 0.016;
    const b = tb > 0 ? env(tb, 0.0005, 0.004) * Math.sin(2 * Math.PI * 2900 * tb) * 0.55 : 0;
    // 高频噪声瞬态，增加"咔哒"质感
    const noise = env(t, 0.0004, 0.0025) * (Math.random() * 2 - 1) * 0.28;
    const v = clamp((a + b + noise) * 0.9, -1, 1);
    L[i] = v;
    R[i] = v * 0.97;
  }
  writeWav(path.join(outDir, "click.wav"), L, R);
}

/* ---------- 背景音乐：Am - F - C - G 电子氛围 ---------- */
function makeBgm(seconds) {
  const n = Math.floor(SR * seconds);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const bpm = 104;
  const beat = 60 / bpm;
  const chords = [
    [220.0, 261.63, 329.63], // Am
    [174.61, 220.0, 261.63], // F
    [261.63, 329.63, 392.0], // C
    [196.0, 246.94, 293.66], // G
  ];
  const bar = beat * 4;
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const barIdx = Math.floor(t / bar) % chords.length;
    const chord = chords[barIdx];
    const inBar = t % bar;

    // Pad：三个正弦叠加 + 缓慢起伏，左右声道轻微失谐做宽度
    let padL = 0;
    let padR = 0;
    const swell = 0.55 + 0.45 * Math.sin((Math.PI * inBar) / bar);
    for (let k = 0; k < 3; k++) {
      const f = chord[k];
      padL += Math.sin(2 * Math.PI * f * t) * (0.055 / (k + 1));
      padR += Math.sin(2 * Math.PI * f * 1.0015 * t) * (0.055 / (k + 1));
    }
    padL *= swell;
    padR *= swell;

    // Sub bass：每拍根音
    const beatPhase = t % beat;
    const subEnv = Math.exp(-beatPhase * 3.2);
    const sub = Math.sin(2 * Math.PI * (chord[0] / 2) * t) * 0.14 * subEnv;

    // Kick：每拍
    const kickEnv = Math.exp(-beatPhase * 16);
    const kick = Math.sin(2 * Math.PI * (52 + 110 * kickEnv) * beatPhase) * 0.30 * kickEnv;

    // Hi-hat：反拍，短噪声
    const off = Math.abs((t + beat / 2) % beat - beat / 2);
    const hatEnv = Math.exp(-off * 90);
    const hat = rnd() * 0.045 * hatEnv;

    // 整体淡入淡出
    const fade = clamp(Math.min(t / 1.2, (seconds - t) / 1.5), 0, 1);
    L[i] = (padL + sub + kick + hat) * fade;
    R[i] = (padR + sub + kick + hat * 0.85) * fade;
  }
  writeWav(path.join(outDir, "bgm.wav"), L, R);
}

makeClick();
makeBgm(30.6);
