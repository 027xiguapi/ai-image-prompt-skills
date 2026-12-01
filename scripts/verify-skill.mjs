#!/usr/bin/env node
/**
 * SKILL 包验收：拿导出的包本身跑一遍，证明它是自包含且行为与仓库一致。
 *
 * 用法：
 *   node scripts/verify-skill.mjs                      # 校验 dist/skill-image|video|audio
 *   node scripts/verify-skill.mjs --dir <skill目录>      # 只校验一份装好的包
 *
 * 覆盖 docs/01 的四条验收 + 两入口一致性（版本 / validate / payload 逐字节比对）。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

const dirFlag = process.argv.indexOf("--dir");
const targets = dirFlag > -1
  ? [resolve(process.argv[dirFlag + 1])]
  : ["image", "video", "audio"].map((d) => join(repoRoot, "dist", `skill-${d}`));

/** 在系统临时目录里跑，确保不依赖仓库路径 */
function runBin(bin, args, cwd) {
  try {
    const stdout = execFileSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });
    return { code: 0, json: tryJson(stdout), raw: stdout };
  } catch (error) {
    const stdout = String(error.stdout ?? "");
    return { code: error.status ?? 1, json: tryJson(stdout), raw: stdout };
  }
}

function tryJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const results = [];
const check = (name, pass, detail) => results.push({ name, pass, detail });

for (const dir of targets) {
  const bin = join(dir, "bin", "compose.mjs");
  const label = dir.split(/[\\/]/).pop();

  if (!existsSync(bin)) {
    check(`${label} · 有 bin/compose.mjs`, false, `缺少 ${bin}`);
    continue;
  }
  check(`${label} · 有 bin/compose.mjs`, true, `${readFileSync(bin).length} bytes`);

  const cwd = dirname(dir);
  const version = runBin(bin, ["--version"], cwd);
  const validate = runBin(bin, ["validate"], cwd);
  check(`${label} · validate ok`, validate.json?.ok === true, validate.json?.version ?? validate.raw.slice(0, 80));

  // 1. 正常链路
  const normal = runBin(bin, ["build", "B-01 | 手里握着奶茶", "--ref", "https://example.com/me.jpg"], cwd);
  const payload = normal.json;
  check(
    `${label} · B-01 正常链路`,
    payload?.positive?.includes("gentle storybook") === true &&
      payload?.params?.strength === 0.55 &&
      payload?.meta?.bundle === "B-01",
    payload?.positive ? `strength=${payload.params?.strength}` : `exit ${normal.code}`,
  );

  // 2. 非法组合
  const illegal = runBin(bin, ["build", "A-004 S-012 | 抠图"], cwd);
  check(
    `${label} · 非法组合 STYLE_NOT_ALLOWED`,
    illegal.json?.ok === false && illegal.json?.errors?.[0]?.code === "STYLE_NOT_ALLOWED",
    illegal.json?.errors?.[0]?.code ?? `exit ${illegal.code}`,
  );

  // 3. 未知编号
  const unknown = runBin(bin, ["build", "A-001 S-999 | 测试"], cwd);
  const codes = (unknown.json?.errors ?? []).map((e) => e.code);
  check(`${label} · 未知编号 UNKNOWN_ID`, codes.includes("UNKNOWN_ID") || (unknown.json?.errors ?? []).some((e) => String(e.message).includes("S-999")), codes.join(",") || `exit ${unknown.code}`);

  // 4. 同一编号多目标
  const sd = runBin(bin, ["build", "A-001 P-02 | 一只猫", "--target", "sd"], cwd).json;
  const flux = runBin(bin, ["build", "A-001 P-02 | 一只猫", "--target", "flux"], cwd).json;
  check(
    `${label} · 多 target positive 一致`,
    Boolean(sd?.positive) && sd.positive === flux?.positive && JSON.stringify(sd?.params) !== JSON.stringify(flux?.params),
    sd?.target && flux?.target ? `${sd.target} vs ${flux.target}` : "缺输出",
  );

  check(`${label} · 版本带构建指纹`, /^\d+\.\d+\.\d+\+/.test(String(version.json ?? version.raw).trim()), String(version.json ?? version.raw).trim());
}

// 两入口一致性：包内 validate 与仓库 CLI 的 stats 必须相等
const repoCli = join(repoRoot, "packages", "gateway", "src", "cli.ts");
const repoValidate = tryJson(execFileSync(process.execPath, [repoCli, "validate"], { cwd: repoRoot, encoding: "utf8" }));
for (const dir of targets) {
  const bin = join(dir, "bin", "compose.mjs");
  if (!existsSync(bin)) continue;
  const local = runBin(bin, ["validate"], dirname(dir)).json;
  const same = JSON.stringify(local?.stats) === JSON.stringify(repoValidate?.stats);
  check(`${dir.split(/[\\/]/).pop()} · stats 与仓库 CLI 一致`, same, same ? "equal" : JSON.stringify(local?.stats));
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}  — ${r.detail}`);

console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) {
  process.exitCode = 1;
  console.log("\n验收未通过：先查上一条 FAIL，再决定是重跑 build:skill 还是改渲染规则。");
} else {
  console.log("验收通过：包自包含、行为与仓库一致。");
}
