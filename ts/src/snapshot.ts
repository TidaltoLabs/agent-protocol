import { isPlainObject } from "./_schema-validator.js";
import { ProtocolValidationError } from "./errors.js";
import type { TurnPhase } from "./phases.js";
import type { AsyncTaskRecord, HitlRequestPayload } from "./tasks.js";

export type { TurnPhase };

export type TurnSnapshotStatus =
  | "idle"
  | "streaming"
  | "awaiting_hitl"
  | "completed"
  | "cancelled"
  | "refused"
  | "error";

export interface TransitionRecord {
  readonly fromPhase: TurnPhase;
  readonly toPhase: TurnPhase;
  readonly step: number;
  readonly reason?: string;
  readonly timestampMs?: number | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SnapshotSubagentStepRecord {
  readonly stepId: string;
  readonly subagentId: string;
  readonly subagentTitle: string;
  readonly title: string;
  readonly status: "running" | "ok" | "error" | "cached" | "blocked" | "warn";
  readonly stepIndex?: number | null;
  readonly phase?: string | null;
  readonly category?: string | null;
  readonly summary?: string | null;
  readonly toolName?: string | null;
  readonly latencyMs?: number | null;
  readonly ok?: boolean | null;
  readonly errorCode?: string | null;
  readonly argsSummary?: Readonly<Record<string, unknown>> | null;
  readonly resultSummary?: Readonly<Record<string, unknown>> | null;
}

export interface SnapshotStepRetryRecord {
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly reasonCode: string;
  readonly reasonText?: string;
  readonly fixHint?: string;
}

export interface SnapshotStepRecord {
  readonly stepId: string;
  readonly toolName: string;
  readonly title: string;
  readonly stage?: string | null;
  readonly stepIndex?: number | null;
  readonly phase?: string | null;
  readonly category?: string | null;
  readonly toolCallId?: string | null;
  readonly parentStepId?: string | null;
  readonly subagentId?: string | null;
  readonly subagentTitle?: string | null;
  readonly status: "running" | "ok" | "error" | "cached" | "blocked" | "warn";
  readonly latencyMs?: number;
  readonly ok?: boolean | null;
  readonly summary?: string | null;
  readonly errorCode?: string | null;
  readonly argsSummary?: Readonly<Record<string, unknown>> | null;
  readonly resultSummary?: Readonly<Record<string, unknown>> | null;
  readonly masked?: boolean;
  readonly hidden?: boolean;
  readonly isMeta?: boolean;
  readonly retries?: readonly SnapshotStepRetryRecord[];
  readonly subagentSteps?: readonly SnapshotSubagentStepRecord[];
}

export interface CustomArtifactRecord {
  readonly artifactId: string;
  readonly artifactType: string;
  readonly title: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly schemaVersion?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface TurnSnapshot {
  readonly runId: string;
  readonly conversationUid: string;
  readonly mode: string;
  readonly status: TurnSnapshotStatus;
  readonly finishReason?: string | null;
  readonly reasonDetail?: string | null;
  readonly thinkingText: string;
  readonly thinkingElapsedMs: number;
  readonly content: string;
  readonly cleanContent: string;
  readonly steps: readonly SnapshotStepRecord[];
  readonly charts: readonly Readonly<Record<string, unknown>>[];
  readonly customArtifacts: readonly CustomArtifactRecord[];
  readonly evidenceTables: readonly Readonly<Record<string, unknown>>[];
  readonly citations: readonly Readonly<Record<string, unknown>>[];
  readonly evidenceMeta: Readonly<Record<string, unknown>>;
  readonly contextCompacted?: Readonly<Record<string, unknown>> | null;
  readonly pendingHitl?: HitlRequestPayload | null;
  readonly tasks: readonly AsyncTaskRecord[];
  readonly usage: Readonly<Record<string, unknown>>;
  readonly telemetry?: Readonly<Record<string, unknown>> | null;
  readonly totalMs?: number | null;
  readonly totalSteps?: number | null;
  readonly error?: Readonly<Record<string, unknown>> | null;
  readonly phase?: TurnPhase | null;
  readonly transitions?: readonly TransitionRecord[];
  /** v1.3 可选 Checkpoint 溯源字段（Pin-on-Ingress 透传） */
  readonly runtimeKey?: string | null;
  readonly checkpointId?: string | null;
  readonly checkpointSha?: string | null;
}

function canonicalizeJsonValue(val: unknown, path = "$", seen: WeakSet<object> = new WeakSet()): unknown {
  if (val === null) {
    return null;
  }
  const valType = typeof val;
  if (valType === "undefined") {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 禁止包含 undefined 值`);
  }
  if (valType === "number") {
    if (!Number.isFinite(val)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 包含非有限数值: ${String(val)}`);
    }
    return val;
  }
  if (valType === "string" || valType === "boolean") {
    return val;
  }
  if (valType === "bigint" || valType === "function" || valType === "symbol") {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 包含非法 JSON 类型: ${valType}`);
  }
  if (Array.isArray(val)) {
    if (seen.has(val)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 存在循环引用`);
    }
    seen.add(val);
    try {
      return val.map((item, idx) => canonicalizeJsonValue(item, `${path}[${idx}]`, seen));
    } finally {
      seen.delete(val);
    }
  }
  if (isPlainObject(val)) {
    if (seen.has(val)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 存在循环引用`);
    }
    seen.add(val);
    try {
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(val).sort()) {
        // 使用 defineProperty 防止字面量 "__proto__" 触发原型 setter 丢键碰撞
        Object.defineProperty(sorted, key, {
          value: canonicalizeJsonValue(val[key], `${path}.${key}`, seen),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return sorted;
    } finally {
      seen.delete(val);
    }
  }
  throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 必须为普通 JSON 对象`);
}

/**
 * 计算引用条目的规范化 JSON 去重键（递归键名排序、紧凑序列化，防 NaN/Infinity/循环引用/undefined）。
 *
 * @param citation - 引用条目对象
 * @returns 稳定去重键字符串
 */
export function citationSignature(citation: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(canonicalizeJsonValue(citation, "$.citation"));
}

/**
 * 按稳定键去重追加引用列表并保持首次出现顺序（与 Python `TurnFrameAccumulator` 策略严格统一）。
 *
 * @param existing - 既有引用列表
 * @param incoming - 新到达的引用列表
 * @returns 去重追加后的新引用列表
 */
export function mergeCitations(
  existing: readonly Readonly<Record<string, unknown>>[],
  incoming: readonly Readonly<Record<string, unknown>>[] | undefined
): Readonly<Record<string, unknown>>[] {
  if (!incoming || incoming.length === 0) {
    return [...existing];
  }
  const seen = new Set<string>();
  const result: Readonly<Record<string, unknown>>[] = [];
  for (const item of existing) {
    const sig = citationSignature(item);
    if (!seen.has(sig)) {
      seen.add(sig);
      result.push(item);
    }
  }
  for (const item of incoming) {
    const sig = citationSignature(item);
    if (!seen.has(sig)) {
      seen.add(sig);
      result.push(item);
    }
  }
  return result;
}
