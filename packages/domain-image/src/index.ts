/** 图片域模块定义 */
import { resolve as resolvePath, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { DomainModule, DomainPrefixes } from "@mediaforge/kernel";
import { buildImagePayload } from "./builders/index.ts";

const here = dirname(fileURLToPath(import.meta.url));

export const IMAGE_PREFIXES: DomainPrefixes = {
  action: "A-",
  style: "S-",
  spec: "SP-",
  param: "P-",
  constraint: "K-",
  bundle: "B-",
  color: "C-",
};

export const imageModule: DomainModule = {
  domain: "image",
  prefixes: IMAGE_PREFIXES,
  styleDir: "styles",
  targets: ["dsh-images", "sd", "flux", "midjourney", "preprocess", "generic"],
  defaultTarget: "dsh-images",
  build: buildImagePayload,
};

/** 图片域的 catalog 目录（仓库内 packages/domain-image/catalog） */
export const imageCatalogDir = resolvePath(here, "..", "catalog");
