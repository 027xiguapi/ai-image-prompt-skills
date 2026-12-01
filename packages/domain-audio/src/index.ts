/** 音频域模块定义：音色放 voices 目录，前缀 AV- */
import { resolve as resolvePath, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { DomainModule, DomainPrefixes } from "@mediaforge/kernel";
import { buildAudioPayload } from "./builders/index.ts";

const here = dirname(fileURLToPath(import.meta.url));

export const AUDIO_PREFIXES: DomainPrefixes = {
  action: "AU-",
  style: "AV-",
  spec: "ASP-",
  param: "AP-",
  constraint: "AK-",
  bundle: "AB-",
  color: "C-",
};

export const audioModule: DomainModule = {
  domain: "audio",
  prefixes: AUDIO_PREFIXES,
  styleDir: "voices",
  targets: ["tts", "music", "audio-proc"],
  defaultTarget: "tts",
  build: buildAudioPayload,
};

export const audioCatalogDir = resolvePath(here, "..", "catalog");
