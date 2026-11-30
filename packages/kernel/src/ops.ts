/**
 * 原子编辑：把「改一下」拆成可逆的最小操作，并维护撤销 / 重做栈。
 *
 * 借鉴 dsh-drawai 的双向人 AI 编辑：AI 的每一步都必须能被解释、被撤回，
 * 而不是一坨黑盒结果覆盖原图。
 */
import type { Issue } from "./types.ts";

export type EditOp =
  | { op: "crop"; x: number; y: number; width: number; height: number }
  | { op: "resize"; width: number; height: number }
  | { op: "grade"; brightness?: number; saturation?: number; gamma?: number }
  | { op: "text"; text: string; x: number; y: number; size?: number; color?: string }
  | { op: "remove"; x: number; y: number; width: number; height: number }
  | { op: "composite"; assetId: string; x: number; y: number; opacity?: number };

export type InverseOp = EditOp | "restore-asset";

export interface AppliedOp {
  seq: number;
  op: EditOp;
  inverse: InverseOp;
  at: string;
  note?: string;
}

export interface OpIssue extends Issue {}

const OPS = new Set(["crop", "resize", "grade", "text", "remove", "composite"]);

/** 结构校验：类型、取值范围、必填字段 */
export function validateOp(op: EditOp, index = 0): Issue[] {
  const issues: Issue[] = [];
  const at = `ops[${index}]`;
  if (!op || typeof op !== "object" || !OPS.has((op as { op?: string }).op ?? "")) {
    return [{ level: "error", code: "OP_UNKNOWN", message: `${at} 不是合法操作` }];
  }
  const num = (v: unknown, field: string, min?: number, max?: number): void => {
    if (!Number.isFinite(v as number)) {
      issues.push({ level: "error", code: "OP_VALUE", message: `${at}.${field} 必须是数字` });
      return;
    }
    if (min !== undefined && (v as number) < min) issues.push({ level: "error", code: "OP_VALUE", message: `${at}.${field} 不能小于 ${min}` });
    if (max !== undefined && (v as number) > max) issues.push({ level: "error", code: "OP_VALUE", message: `${at}.${field} 不能大于 ${max}` });
  };

  switch (op.op) {
    case "crop":
    case "remove":
      num(op.x, "x", 0);
      num(op.y, "y", 0);
      num(op.width, "width", 1);
      num(op.height, "height", 1);
      break;
    case "resize":
      num(op.width, "width", 1);
      num(op.height, "height", 1);
      break;
    case "grade":
      if (op.brightness !== undefined) num(op.brightness, "brightness", 0, 4);
      if (op.saturation !== undefined) num(op.saturation, "saturation", 0, 4);
      if (op.gamma !== undefined) num(op.gamma, "gamma", 0.1, 5);
      if (op.brightness === undefined && op.saturation === undefined && op.gamma === undefined) {
        issues.push({ level: "warn", code: "OP_NOOP", message: `${at} grade 没给任何参数，等于空操作` });
      }
      break;
    case "text":
      if (!op.text || !String(op.text).trim()) issues.push({ level: "error", code: "OP_VALUE", message: `${at}.text 不能为空` });
      num(op.x, "x");
      num(op.y, "y");
      if (op.size !== undefined) num(op.size, "size", 4, 400);
      break;
    case "composite":
      if (!op.assetId) issues.push({ level: "error", code: "OP_VALUE", message: `${at}.assetId 必填` });
      num(op.x, "x");
      num(op.y, "y");
      if (op.opacity !== undefined) num(op.opacity, "opacity", 0, 1);
      break;
  }
  return issues;
}

/** 逆操作：亮度/饱和度可数学抵消，几何裁切只能回到快照 */
export function inverseOf(op: EditOp): InverseOp {
  switch (op.op) {
    case "grade":
      return {
        op: "grade",
        brightness: op.brightness ? 1 / op.brightness : 1,
        saturation: op.saturation ? 1 / op.saturation : 1,
        gamma: op.gamma ? 1 / op.gamma : 1,
      };
    case "resize":
      return "restore-asset";
    case "crop":
      return "restore-asset";
    case "remove":
      return "restore-asset";
    case "text":
      return "restore-asset";
    case "composite":
      return "restore-asset";
  }
}

export function describeOp(op: EditOp): string {
  switch (op.op) {
    case "crop":
      return `裁切 ${op.width}×${op.height} @ (${op.x},${op.y})`;
    case "resize":
      return `缩放到 ${op.width}×${op.height}`;
    case "grade":
      return `调色 亮度 ${op.brightness ?? 1} / 饱和 ${op.saturation ?? 1} / γ ${op.gamma ?? 1}`;
    case "text":
      return `文字「${op.text}」@ (${op.x},${op.y})`;
    case "remove":
      return `擦除 ${op.width}×${op.height} @ (${op.x},${op.y})`;
    case "composite":
      return `叠加素材 ${op.assetId}`;
  }
}

export class EditStack {
  #undo: AppliedOp[] = [];
  #redo: AppliedOp[] = [];
  #seq = 0;

  get size(): number {
    return this.#undo.length;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  list(): AppliedOp[] {
    return [...this.#undo];
  }

  push(op: EditOp, note?: string): AppliedOp {
    const issues = validateOp(op);
    const error = issues.find((i) => i.level === "error");
    if (error) throw new Error(`非法编辑操作: ${error.message}`);
    const applied: AppliedOp = {
      seq: ++this.#seq,
      op,
      inverse: inverseOf(op),
      at: new Date().toISOString(),
      ...(note ? { note } : {}),
    };
    this.#undo.push(applied);
    this.#redo.length = 0;
    return applied;
  }

  /** 弹出最近一条及其逆操作；调用方负责真正把图恢复到快照或应用 inverse */
  undo(): AppliedOp | undefined {
    const last = this.#undo.pop();
    if (!last) return undefined;
    this.#redo.push(last);
    return last;
  }

  redo(): AppliedOp | undefined {
    const last = this.#redo.pop();
    if (!last) return undefined;
    this.#undo.push(last);
    return last;
  }

  toJSON(): { applied: AppliedOp[]; undone: AppliedOp[]; seq: number } {
    return { applied: [...this.#undo], undone: [...this.#redo], seq: this.#seq };
  }

  static fromJSON(data: { applied?: AppliedOp[]; undone?: AppliedOp[]; seq?: number }): EditStack {
    const stack = new EditStack();
    stack.#undo = data.applied ?? [];
    stack.#redo = data.undone ?? [];
    stack.#seq = data.seq ?? stack.#undo.length;
    return stack;
  }
}
