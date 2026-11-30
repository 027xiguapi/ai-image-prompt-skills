/**
 * 形态 A：SKILL 包导出（三域各一份）。
 *
 * 这一层必须保持"薄"：只调用网关，不携带任何业务规则。
 * 业务规则一旦写进适配器，就会在各个分发形态之间产生版本漂移。
 */
import { createGateway } from "@mediaforge/gateway";

const outDir = process.argv[2] ?? "dist";
const gw = createGateway();

const broken = [...gw.entries.entries()].filter(([, entry]) => entry.catalog.loadErrors.length > 0);
if (broken.length > 0) {
  console.error(JSON.stringify({ ok: false, errors: broken.map(([d, e]) => ({ domain: d, errors: e.catalog.loadErrors })) }, null, 2));
  process.exit(1);
}

const skills = gw.exportAll(outDir);
console.log(JSON.stringify({ ok: true, outDir, skills: skills.map((d) => `${outDir}/skill-${d}`) }, null, 2));
