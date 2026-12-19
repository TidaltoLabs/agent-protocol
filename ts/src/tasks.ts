import { PROTOCOL_SCHEMA } from "./_schema.generated.js";
import { ProtocolValidationError } from "./errors.js";

/** 任务状态 7 枚举常量列表（派生自单一事实源 Schema） */
export const TASK_STATUSES = PROTOCOL_SCHEMA.$defs.TaskStatus.enum;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** 任务终态 5 枚举集合（派生自单一事实源 Schema） */
export const TERMINAL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>(
  PROTOCOL_SCHEMA.$defs.TerminalTaskStatus.enum
);

/** 护栏决策来源 4 枚举常量列表（派生自单一事实源 Schema） */
export const GUARD_SOURCES = PROTOCOL_SCHEMA.$defs.GuardSource.enum;
export type GuardSource = (typeof GUARD_SOURCES)[number];

export type HitlKind = "clarification" | "disambiguation" | "approval" | "form";

export type HitlAction = "confirm" | "revise" | "cancel";

export type HitlFieldType =
  | "text"
  | "textarea"
  | "number"
  | "select"
  | "multiselect"
  | "boolean"
  | "date";

const VALID_TASK_STATUSES: ReadonlySet<string> = new Set(TASK_STATUSES);
const VALID_GUARD_SOURCES: ReadonlySet<string> = new Set(GUARD_SOURCES);

/**
 * 校验并归一化标准 `GuardSource`，空值或非法值返回 null（与 Python 端严格对齐）。
 *
 * @param raw - 原始护栏来源输入
 * @returns 归一化后的 `GuardSource` 或 `null`
 */
export function normalizeGuardSource(raw: unknown): GuardSource | null {
  if (raw === null || raw === undefined || typeof raw !== "string") {
    return null;
  }
  const clean = raw.trim().toLowerCase();
  if (!clean || !VALID_GUARD_SOURCES.has(clean)) {
    return null;
  }
  return clean as GuardSource;
}

/**
 * 将 TaskStatus 输入归一化为标准小写枚举，非法值抛出 `ProtocolValidationError`（与 Python 端同源）。
 *
 * @param raw - 原始任务状态输入
 * @returns 归一化后的标准小写任务状态
 */
export function normalizeTaskStatus(raw: unknown): TaskStatus {
  if (typeof raw !== "string") {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 TaskStatus: ${String(raw)}`);
  }
  const clean = raw.trim().toLowerCase();
  if (!VALID_TASK_STATUSES.has(clean)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 TaskStatus: ${raw}`);
  }
  return clean as TaskStatus;
}

export interface TurnUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
  cacheHitPct?: number | null;
}

export interface ArtifactRef {
  artifactUid: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  expiresAt?: string | null;
  downloadUrl?: string | null;
}

export interface AsyncTaskRecord {
  taskUid: string;
  taskType: string;
  title: string;
  status: TaskStatus;
  stage?: string | null;
  progressPct: number;
  conversationUid?: string | null;
  ownerId?: string | null;
  workerId?: string | null;
  artifact?: ArtifactRef | null;
  summaryPayload?: Record<string, unknown>;
  errorMessage?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface HitlOption {
  id: string;
  label: string;
  description?: string | null;
  metadata?: Record<string, unknown>;
}

export interface HitlFormField {
  name: string;
  label: string;
  fieldType: HitlFieldType;
  required?: boolean;
  placeholder?: string | null;
  defaultValue?: unknown;
  options?: HitlOption[];
  allowCustom?: boolean;
  description?: string | null;
}

export interface HitlRequestPayload {
  requestId: string;
  kind: HitlKind;
  prompt: string;
  entityType?: string | null;
  options: HitlOption[];
  multiSelect?: boolean;
  fields?: HitlFormField[];
  initialValues?: Record<string, unknown>;
  submitLabel?: string | null;
  allowCustomInput?: boolean;
  customInputLabel?: string | null;
  customInputPlaceholder?: string | null;
  metadata?: Record<string, unknown>;
}

export interface HitlResolution {
  requestId: string;
  selectedOptionId?: string | null;
  selectedOptionIds?: string[];
  approved?: boolean | null;
  action?: HitlAction | null;
  customInput?: string | null;
  payload?: Record<string, unknown>;
}

function defineSafeProp(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true
  });
}

function pickNonEmptyStr(patchVal: string | null | undefined, prevVal: string | null | undefined): string | null;
function pickNonEmptyStr(
  patchVal: string | null | undefined,
  prevVal: string | null | undefined,
  fallback: string
): string;
function pickNonEmptyStr(
  patchVal: string | null | undefined,
  prevVal: string | null | undefined,
  fallback?: string
): string | null {
  if (typeof patchVal === "string" && patchVal.length > 0) {
    return patchVal;
  }
  if (prevVal !== undefined && prevVal !== null) {
    return prevVal;
  }
  return fallback ?? null;
}

function fillIfEmptyStr(patchVal: string | null | undefined, prevVal: string | null | undefined): string | null;
function fillIfEmptyStr(
  patchVal: string | null | undefined,
  prevVal: string | null | undefined,
  fallback: string
): string;
function fillIfEmptyStr(
  patchVal: string | null | undefined,
  prevVal: string | null | undefined,
  fallback?: string
): string | null {
  if (prevVal !== undefined && prevVal !== null && prevVal !== "") {
    return prevVal;
  }
  if (typeof patchVal === "string" && patchVal.length > 0) {
    return patchVal;
  }
  if (prevVal !== undefined && prevVal !== null) {
    return prevVal;
  }
  return fallback ?? null;
}

function validateProgressPct(rawPct: unknown): number {
  if (typeof rawPct !== "number" || !Number.isInteger(rawPct) || rawPct < 0 || rawPct > 100) {
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `progressPct 必须为 0~100 之间的整数，收到: ${String(rawPct)}`
    );
  }
  return rawPct;
}

/**
 * 安全增量合并异步任务状态帧，实施终态异态冻结与同终态防倒退保护（与 Python 端完全同构）。
 *
 * @param prev - 先前的异步任务记录，首次创建时传入 `null` 或 `undefined`
 * @param patch - 新到达的增量补丁对象
 * @returns 合并后的新 `AsyncTaskRecord`
 */
export function mergeTaskRecord(
  prev: AsyncTaskRecord | undefined | null,
  patch: Partial<Omit<AsyncTaskRecord, "status">> & {
    taskUid?: string;
    status?: TaskStatus | string;
  }
): AsyncTaskRecord {
  if (patch.taskUid !== undefined && patch.taskUid !== null && typeof patch.taskUid !== "string") {
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `mergeTaskRecord 的 taskUid 必须为字符串，收到: ${typeof patch.taskUid}`
    );
  }
  const taskUid = pickNonEmptyStr(patch.taskUid, prev?.taskUid, "");
  if (!taskUid) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "mergeTaskRecord 需要非空 taskUid");
  }
  const incomingStatus =
    patch.status !== undefined && patch.status !== null
      ? normalizeTaskStatus(patch.status)
      : (prev?.status ?? "queued");

  const isPrevTerminal = Boolean(prev && TERMINAL_TASK_STATUSES.has(prev.status));
  // 异态终态单调保护：已进入终态后，任何异态变更一律冻结保留原终态及其全部业务元数据
  const lateActiveIgnored = Boolean(isPrevTerminal && prev && incomingStatus !== prev.status);
  // 同终态重放防倒退保护：允许补填空缺字段与缺键，但禁止回退进度与覆写已定稿值
  const sameTerminalReplay = Boolean(isPrevTerminal && prev && incomingStatus === prev.status);
  const finalStatus: TaskStatus = lateActiveIgnored && prev ? prev.status : incomingStatus;

  let progressPct: number;
  if (lateActiveIgnored && prev) {
    progressPct = finalStatus === "succeeded" ? 100 : prev.progressPct;
  } else if (sameTerminalReplay && prev) {
    if (patch.progressPct !== undefined && patch.progressPct !== null) {
      const validPct = validateProgressPct(patch.progressPct);
      progressPct = finalStatus === "succeeded" ? 100 : Math.max(prev.progressPct, validPct);
    } else {
      progressPct = finalStatus === "succeeded" ? 100 : prev.progressPct;
    }
  } else if (patch.progressPct !== undefined && patch.progressPct !== null) {
    progressPct = validateProgressPct(patch.progressPct);
  } else {
    progressPct = finalStatus === "succeeded" ? 100 : (prev?.progressPct ?? 0);
  }

  const summaryPayload: Record<string, unknown> = {};
  if (prev?.summaryPayload && typeof prev.summaryPayload === "object") {
    for (const k of Object.keys(prev.summaryPayload)) {
      defineSafeProp(summaryPayload, k, prev.summaryPayload[k]);
    }
  }
  if (!lateActiveIgnored && patch.summaryPayload && typeof patch.summaryPayload === "object") {
    for (const k of Object.keys(patch.summaryPayload)) {
      if (sameTerminalReplay) {
        if (!Object.hasOwn(summaryPayload, k)) {
          defineSafeProp(summaryPayload, k, patch.summaryPayload[k]);
        }
      } else {
        defineSafeProp(summaryPayload, k, patch.summaryPayload[k]);
      }
    }
  }

  if (lateActiveIgnored && prev) {
    return {
      taskUid,
      taskType: prev.taskType,
      title: prev.title,
      status: finalStatus,
      stage: prev.stage ?? null,
      progressPct,
      conversationUid: prev.conversationUid ?? null,
      ownerId: prev.ownerId ?? null,
      workerId: prev.workerId ?? null,
      artifact: prev.artifact ?? null,
      summaryPayload,
      errorMessage: prev.errorMessage ?? null,
      createdAt: prev.createdAt ?? null,
      updatedAt: prev.updatedAt ?? null
    };
  }

  if (sameTerminalReplay && prev) {
    return {
      taskUid,
      taskType: fillIfEmptyStr(patch.taskType, prev.taskType, "async_job"),
      title: fillIfEmptyStr(patch.title, prev.title, taskUid),
      status: finalStatus,
      stage: fillIfEmptyStr(patch.stage, prev.stage),
      progressPct,
      conversationUid: fillIfEmptyStr(patch.conversationUid, prev.conversationUid),
      ownerId: fillIfEmptyStr(patch.ownerId, prev.ownerId),
      workerId: fillIfEmptyStr(patch.workerId, prev.workerId),
      artifact: prev.artifact != null ? prev.artifact : (patch.artifact ?? null),
      summaryPayload,
      errorMessage: fillIfEmptyStr(patch.errorMessage, prev.errorMessage),
      createdAt: fillIfEmptyStr(patch.createdAt, prev.createdAt),
      updatedAt: fillIfEmptyStr(patch.updatedAt, prev.updatedAt)
    };
  }

  return {
    taskUid,
    taskType: pickNonEmptyStr(patch.taskType, prev?.taskType, "async_job"),
    title: pickNonEmptyStr(patch.title, prev?.title, taskUid),
    status: finalStatus,
    stage: patch.stage != null ? patch.stage : (prev?.stage ?? null),
    progressPct,
    conversationUid: pickNonEmptyStr(patch.conversationUid, prev?.conversationUid),
    ownerId: pickNonEmptyStr(patch.ownerId, prev?.ownerId),
    workerId: pickNonEmptyStr(patch.workerId, prev?.workerId),
    artifact: patch.artifact != null ? patch.artifact : (prev?.artifact ?? null),
    summaryPayload,
    errorMessage: patch.errorMessage != null ? patch.errorMessage : (prev?.errorMessage ?? null),
    createdAt: pickNonEmptyStr(patch.createdAt, prev?.createdAt),
    updatedAt: pickNonEmptyStr(patch.updatedAt, prev?.updatedAt)
  };
}

export interface DecisionTelemetry {
  system1Ready: boolean;
  guardVerdict?: string | null;
  guardSource: GuardSource;
  guardLatencyMs: number;
  modelSlot?: string | null;
  providerId?: string | null;
  llmCalls?: number;
  fastLaneRoute?: string | null;
  subagentRoutingMode?: string | null;
  routedPacks: string[];
  compactedLayers: string[];
  breakerTrippedScopes: string[];
}
