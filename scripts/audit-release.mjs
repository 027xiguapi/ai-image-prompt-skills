#!/usr/bin/env node
/**
 * 发布前审计（对齐 handraw-style 的 scripts/audit_release.py）。
 *
 * 检查 git 候选文件（已跟踪 + 未忽略的未跟踪文件；不含历史与被忽略的私有文件）：
 *   - 本机绝对路径（Windows 盘符 / file:///C: / /Users|home/xxx/）
 *   - 私钥、access token、凭据字面量
 *   - 视频文件混入（发布包只含源码与 skill，视频用外部服务）
 * 只报 file + line + kind，绝不打印命中值本身。
 *
 * 文档示例白名单：占位符、Program Files（node 路径示例）、path/to、example.com 等。
 *
 * 用法：node scripts/audit-release.mjs [--json <path>]
 * 退出码 0 = 通过，2 = 有问题。
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

const PATTERNS = {
  local_path: /(?<![a-z0-9\\])(?:[a-z]:[\\/]|file:\/\/\/[a-z]:|\/(?:Users|home)\/[A-Za-z0-9_-]+\/)[^\s"'<>`]*/i,
  private_key: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  access_token: /(?<![\w-])(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16})/,
  credential_literal: /(?:api[_-]?key|access[_-]?token|secret[_-]?key|password|app[_-]?secret)\s*["']?\s*[:=]\s*["']([^"'\n]{8,})/i,
};

// 这些是文档里的合法示例，不算泄漏
const ALLOW = {
  local_path: [
    /<[^>]*>/,              // <INSTALL_DIR> / <绝对路径> / <仓库根> 等占位符
    /Program Files/i,       // node 可执行文件示例路径
    /path[\\/]+to/i,        // path/to 伪路径
    /example\.(com|org|net)/i,
    /node_modules/i,        // 文档里描述依赖位置
    /<repo>/i,
  ],
  credential_literal: [
    /env:[A-Za-z0-9_]+/,          // env:XXX 环境变量引用，不是真凭据
    /\$\{?[A-Z_]+/i,              // ${ENV} / $ENV 占位符
    /mediaforge_NOT_SET_VAR/,     // 测试用例故意用的空变量
  ],
};
// 整行含这些标记时，该行所有命中都视为文档示例
const LINE_ALLOW = /<[^>]*>|Program Files|path[\\/]+to|example\.(com|org|net)|node_modules|Windows 盘符|绝对路径/i;
const SENSITIVE_FILENAME = /(?:^|\/)(?:\.env(?:\.|$)|id_rsa$|id_ed25519$|credentials\.json$|cookies\.json$|.*\.pem$)/i;
const VIDEO_EXT = /\.(mp4|mov|webm|m4v|mkv|avi|wmv|mpg|mpeg|mts|m2ts)$/i;
// 只把这些当文本扫；跳过图片/字体/压缩包等二进制（Node 读二进制不抛错，会误报）
const TEXT_EXT = /\.(md|txt|json|jsonl|ts|tsx|js|mjs|cjs|py|ps1|sh|html|css|yml|yaml|toml|example|mdx)$/i;
const isText = (name) => TEXT_EXT.test(name) || /\.env(\.|$)/i.test(name) || !/\.[^./]+$/.test(name);

function candidates(root) {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
  return [...new Set(out.split("\0").filter(Boolean))].sort();
}

function audit(root = repoRoot) {
  const names = candidates(root);
  const findings = [];
  let texts = 0;
  const videos = [];
  for (const name of names) {
    const abs = join(root, name);
    if (!existsSync(abs)) continue;
    if (VIDEO_EXT.test(name)) videos.push(name);
    if (SENSITIVE_FILENAME.test(name) && !name.endsWith(".env.example")) {
      findings.push({ file: name, line: 0, kind: "private_config_or_key_filename" });
    }
    if (!isText(name)) continue;
    let text;
    try { text = readFileSync(abs, "utf8"); } catch { continue; }
    texts++;
    text.split("\n").forEach((line, idx) => {
      for (const [kind, pattern] of Object.entries(PATTERNS)) {
        const matches = [...line.matchAll(new RegExp(pattern.source, pattern.flags.replace("g", "") + "g"))];
        if (!matches.length) continue;
        const allowed = LINE_ALLOW.test(line) || matches.every((m) => (ALLOW[kind] ?? []).some((re) => re.test(m[0])));
        if (!allowed) findings.push({ file: name, line: idx + 1, kind });
      }
    });
  }
  for (const name of videos) findings.push({ file: name, line: 0, kind: "video_in_release" });
  const counts = findings.reduce((acc, f) => { acc[f.kind] = (acc[f.kind] ?? 0) + 1; return acc; }, {});
  return {
    scope: "git 已跟踪 + 未忽略的未跟踪文件；不含 git 历史与被忽略的私有文件",
    candidate_files: names.length,
    text_files: texts,
    issue_counts: counts,
    issues: findings,
    passed: findings.length === 0,
  };
}

const result = audit();
const jsonIdx = process.argv.indexOf("--json");
if (jsonIdx > -1) {
  const p = resolve(process.argv[jsonIdx + 1]);
  writeFileSync(p, `${JSON.stringify(result, null, 2)}\n`, "utf8");
}
console.log(JSON.stringify(result, null, 2));
process.exit(result.passed ? 0 : 2);
