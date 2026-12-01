/**
 * CLI 参数解析（仓库 CLI 与 SKILL 包内 bundle 共用）。
 *
 * 只做「文本 → Selection」的解析，不含任何业务规则；
 * 校验与渲染一律交给 kernel，避免两个入口各自解释一遍编号。
 */
import type { Domain, Selection } from "@mediaforge/kernel";

export const ID_RE = /(?:^|[^A-Za-z0-9])((?:VSP|VK|VB|VA|VS|VP|ASP|AK|AB|AU|AV|AP|SP|K|B|A|S|P|C)-\d{1,3})/g;
export const DOMAIN_RE = /^image|video|audio$/;

export function print(value: unknown): void {
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
}

/**
 * 把 argv 还原成一行文本。
 * 含空格的参数加引号，否则下游 extractFlag 会把它从第一个空格切断
 * （Windows 的 skill 安装路径几乎必含空格，如 "Doubao\User Data"）。
 */
export function joinArgv(tokens: string[]): string {
  return tokens
    .map((token) => (/\s/.test(token) ? `"${token.replace(/"/g, '\\"')}"` : token))
    .join(" ")
    .trim();
}

export function extractFlag(text: string, name: string): { value?: string; rest: string } {
  const re = new RegExp(`--${name}(?:=|\\s+)(?:"([^"]*)"|(\\S+))`);
  const match = text.match(re);
  if (!match) return { rest: text };
  return { value: match[1] ?? match[2], rest: text.replace(re, " ").replace(/\s+/g, " ").trim() };
}

export function parseDomain(value?: string): Domain | undefined {
  if (!value) return undefined;
  return DOMAIN_RE.test(value) ? (value as Domain) : undefined;
}

/** 参数被引号包住时剥掉外层引号（句首/句尾各剥一个，避免引号混进提示词） */
function unwrap(text: string): string {
  let t = text.trim();
  if (t.startsWith('"')) t = t.slice(1);
  if (t.endsWith('"')) t = t.slice(0, -1);
  return t.trim();
}

export function parseSelection(text: string): Selection {
  const [headRaw, ...tailRaw] = text.split("|");
  const head = unwrap(headRaw);
  const ids: string[] = [];
  for (const m of head.matchAll(ID_RE)) ids.push(m[1].toUpperCase());

  return {
    actionId: ids.find((i) => /^VA-|^AU-|^A-/.test(i)),
    styleIds: ids.filter((i) => /^VS-|^AV-|^S-/.test(i)),
    specId: ids.find((i) => /^VSP-|^ASP-|^SP-/.test(i)),
    paramId: ids.find((i) => /^VP-|^AP-|^P-/.test(i)),
    constraintIds: ids.filter((i) => /^VK-|^AK-|^K-/.test(i)),
    bundleId: ids.find((i) => /^VB-|^AB-|^B-/.test(i)),
    colorIds: ids.filter((i) => /^C-/.test(i)),
    customPrompt: unwrap(tailRaw.join("|")) || undefined,
  };
}

/** build / run 共用的 flag 抽取顺序：先抽完所有 flag，剩下的才是选择表达式 */
export function splitSelectionFlags(text: string): {
  domain: ReturnType<typeof extractFlag>;
  target: ReturnType<typeof extractFlag>;
  ref: ReturnType<typeof extractFlag>;
  first: ReturnType<typeof extractFlag>;
  last: ReturnType<typeof extractFlag>;
  audio: ReturnType<typeof extractFlag>;
  script: ReturnType<typeof extractFlag>;
  rest: string;
} {
  const domain = extractFlag(text, "domain");
  const target = extractFlag(domain.rest, "target");
  const ref = extractFlag(target.rest, "ref");
  const first = extractFlag(ref.rest, "first");
  const last = extractFlag(first.rest, "last");
  const audio = extractFlag(last.rest, "audio");
  const script = extractFlag(audio.rest, "script");
  return { domain, target, ref, first, last, audio, script, rest: script.rest };
}

export function applyAssetFlags(selection: Selection, flags: ReturnType<typeof splitSelectionFlags>): Selection {
  if (flags.ref.value) selection.referenceImage = flags.ref.value;
  if (flags.first.value) selection.firstFrame = flags.first.value;
  if (flags.last.value) selection.lastFrame = flags.last.value;
  if (flags.audio.value) selection.referenceAudio = flags.audio.value;
  if (flags.script.value) selection.scriptPath = flags.script.value;
  if (flags.target.value) selection.target = flags.target.value;
  return selection;
}
