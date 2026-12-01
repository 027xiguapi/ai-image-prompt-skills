export * from "./types.ts";
export type { DomainModule, DomainPrefixes, BuildContext } from "./domain.ts";
export { basePayload, metaOf } from "./domain.ts";
export { loadDomainCatalog, catalogStats, findRule, validateRefs, serializeCatalog, hydrateCatalog, resolvePolicy } from "./catalog.ts";
export type { PlainCatalog } from "./catalog.ts";
export { resolve, expandBundle } from "./resolver.ts";
export { validate, splitIssues } from "./rule-engine.ts";
export { runProcessors } from "./pipeline.ts";
export { search } from "./search.ts";
export { composeWithDomain } from "./compose.ts";
export { executePayload } from "./run.ts";
export { loadConfig, buildExecutors } from "./config.ts";
export { ExecutorRouter, MockExecutor, HttpExecutor, ExecutorError } from "./executors/index.ts";
export type { MediaExecutor, GeneratedAsset, ExecutionResult, ExecuteContext, HttpExecutorConfig, MediaType } from "./executors/index.ts";
export { exportSkill } from "./export-skill.ts";

// v0.4：画廊 / 能力表 / 时间轴 / 原子编辑 / 画布 / 凭据
export { AssetStore, ingestFile } from "./assets.ts";
export type { GalleryEntry, GalleryDoc, GalleryFilter, PutOptions, AssetKind } from "./assets.ts";
export { CapabilityRegistry, DEFAULT_PROVIDERS } from "./capabilities.ts";
export type { ProviderCapability, CapabilityQuery } from "./capabilities.ts";
export { validateTimeline, compileTimeline, buildTimeline, MIN_FPS, MAX_FPS } from "./timeline.ts";
export type { Timeline, TimelineShot, ShotTransition, FramePlan, TimelinePlan } from "./timeline.ts";
export { validateOp, inverseOf, describeOp, EditStack } from "./ops.ts";
export type { EditOp, InverseOp, AppliedOp } from "./ops.ts";
export { createCanvas, validateCanvas, normalizeCanvas, addLayer, removeLayer, canvasToTimeline, timelineToCanvas } from "./canvas.ts";
export type { CanvasDoc, CanvasLayer, LayerKind } from "./canvas.ts";
export { resolveSecret, requireSecret, maskSecret, firstAvailable, SecretError } from "./secrets.ts";
export type { SecretResolution, SecretSource } from "./secrets.ts";
