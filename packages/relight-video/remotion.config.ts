import { Config } from "@remotion/cli/config";

// public/ 下的 relight 是指向 packages/web/public/relight 的目录链接，
// 直接复用主站构建好的图片，不复制素材。
Config.setOverwriteOutput(true);
