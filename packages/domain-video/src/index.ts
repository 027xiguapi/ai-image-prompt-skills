/** 视频域模块定义 */
import { resolve as resolvePath, dirname } from "node:path";import { fileURLToPath } from "node:url";
import type { DomainModule, DomainPrefixes } from "@mediaforge/kernel";
import { buildVideoPayload } from "./builders/index.ts";

const here = dirname(fileURLToPath(import.meta.url));

export const VIDEO_PREFIXES: DomainPrefixes = {
  action: "VA-",
  style: "VS-",
  spec: "VSP-",
  param: "VP-",
  constraint: "VK-",
  bundle: "VB-",
  color: "C-",
};

export const videoModule: DomainModule = {
  domain: "video",
  prefixes: VIDEO_PREFIXES,
  styleDir: "styles",
  targets: ["local-video", "comfyui", "seedance", "kling", "generic-video", "video-edit", "ffmpeg"],
  defaultTarget: "generic-video",
  build: buildVideoPayload,
};

export const videoCatalogDir = resolvePath(here, "..", "catalog");
