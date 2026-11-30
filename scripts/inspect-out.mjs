/** 打印 out/ 下各结果的体积、尺寸、通道与带 alpha 的比例 */
import sharp from "sharp";
import { readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const roots = ["out/c", "out/r", "out/f", "out/u", "out/k", "out/e"];

for (const dir of roots) {
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    const meta = await sharp(file).metadata();
    const stat = statSync(file);
    let transparentRatio = "";
    if (meta.hasAlpha) {
      const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
      let clear = 0;
      for (let i = 3; i < data.length; i += info.channels) if (data[i] === 0) clear++;
      transparentRatio = ` alpha=0 ${((clear / (info.width * info.height)) * 100).toFixed(1)}%`;
    }
    console.log(
      `${file.padEnd(18)} ${String(stat.size).padStart(7)}B  ${meta.format.padEnd(4)} ${meta.width}x${meta.height} ch=${meta.channels}${transparentRatio}`,
    );
  }
}
console.log(`\nsource           ${String(statSync("out/fx-photo.png").size).padStart(7)}B  png 600x600`);
