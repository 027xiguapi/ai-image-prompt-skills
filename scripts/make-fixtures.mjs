/**
 * 生成两张本地测试图（不联网）：
 *   out/fx-photo.png  600×600 白底 + 彩色圆，用来测压缩 / 改尺寸 / 转格式 / 放大 / 抠图
 *   out/fx-text.png   800×240 白底黑字，用来测 OCR
 *
 * 用法：node scripts/make-fixtures.mjs
 */
import sharp from "sharp";
import { mkdirSync } from "node:fs";

mkdirSync("out", { recursive: true });

const circle = `<svg width="600" height="600" xmlns="http://www.w3.org/2000/svg">
  <rect width="600" height="600" fill="#ffffff"/>
  <circle cx="300" cy="290" r="170" fill="#e8a13a"/>
  <circle cx="240" cy="240" r="42" fill="#ffffff" opacity="0.85"/>
  <text x="300" y="470" font-family="Arial" font-size="40" fill="#333333" text-anchor="middle">MediaForge</text>
</svg>`;

const text = `<svg width="800" height="240" xmlns="http://www.w3.org/2000/svg">
  <rect width="800" height="240" fill="#ffffff"/>
  <text x="40" y="80" font-family="Arial" font-size="44" fill="#111111">MEDIAFORGE OCR TEST</text>
  <text x="40" y="160" font-family="Arial" font-size="36" fill="#222222">Order No: 2026-1130</text>
</svg>`;

await sharp(Buffer.from(circle)).png({ compressionLevel: 9 }).toFile("out/fx-photo.png");
await sharp(Buffer.from(text)).png({ compressionLevel: 9 }).toFile("out/fx-text.png");

console.log("fixtures ready: out/fx-photo.png, out/fx-text.png");
