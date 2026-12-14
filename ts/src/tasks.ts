import { ProtocolValidationError } from "./errors.js";

export type TaskStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "expired";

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

export type GuardSource = "rule" | "decision_model" | "llm_fallback" | "fail_open";

const VALID_TASK_STATUSES = new Set<string>([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
  "expired"
]);

const TERMINAL_TASK_STATUSES = new Set<string>(["succeeded", "failed", "cancelled", "interrupted", "expired"]);

const VALID_GUARD_SOURCES = new Set<string>(["rule", "decision_model", "llm_fallback", "fail_open"]);

/**
 * 校验并归一化标准 `GuardSource`，空值或非法值返回 null（与 Python 端严格对齐）。
 */
export function normalizeGuardSource(raw: unknown): GuardSource | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const clean = String(raw).trim().toLowerCase();
  if (!clean || !VALID_GUARD_SOURCES.has(clean)) {
    return null;
  }
  return clean as GuardSource;
}

/**
 * 将 TaskStatus 输入归一化为标准小写枚举，非法值抛出异常（与 Python 端同源）。
 */
export function normalizeTaskStatus(raw: string): TaskStatus {
  const clean = String(raw).trim().toLowerCase();
  if (!VALID_TASK_STATUSES.has(clean)) {
    throw new Error(`非法 TaskStatus: ${raw}`);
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

/**
 * 安全增量合并异步任务状态帧，保留已有上下文非空字段并屏蔽终态后迟到的状态与元数据覆写。
 */
export function mergeTaskRecord(
  prev: AsyncTaskRecord | undefined | null,
  patch: Partial<Omit<AsyncTaskRecord, "status">> & {
    taskUid?: string;
    status?: TaskStatus | string;
  }
): AsyncTaskRecord {
  const taskUid = pickNonEmptyStr(patch.taskUid, prev?.taskUid, "");
  if (!taskUid) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "mergeTaskRecord 需要非空 taskUid");
  }
  const incomingStatus = patch.status !== undefined ? normalizeTaskStatus(patch.status) : (prev?.status ?? "queued");
  // 终态单调保护：已进入终态后，任何异态变更一律冻结保留原终态及其全部业务元数据
  const lateActiveIgnored = Boolean(prev && TERMINAL_TASK_STATUSES.has(prev.status) && incomingStatus !== prev.status);
  const finalStatus: TaskStatus = lateActiveIgnored && prev ? prev.status : incomingStatus;

  let progressPct: number;
  if (!lateActiveIgnored && patch.progressPct != null) {
    if (typeof patch.progressPct !== "number" || !Number.isInteger(patch.progressPct) || patch.progressPct < 0 || patch.progressPct > 100) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `progressPct 必须为 0~100 之间的整数，收到: ${String(patch.progressPct)}`);
    }
    progressPct = patch.progressPct;
  } else {
    progressPct = finalStatus === "succeeded" ? 100 : (prev?.progressPct ?? 0);
  }

  const summaryPayload: Record<string, unknown> = lateActiveIgnored
    ? { ...(prev?.summaryPayload ?? {}) }
    : { ...(prev?.summaryPayload ?? {}), ...(patch.summaryPayload ?? {}) };

  return {
    taskUid,
    taskType: lateActiveIgnored ? (prev?.taskType ?? "async_job") : pickNonEmptyStr(patch.taskType, prev?.taskType, "async_job"),
    title: lateActiveIgnored ? (prev?.title ?? taskUid) : pickNonEmptyStr(patch.title, prev?.title, taskUid),
    status: finalStatus,
    stage: lateActiveIgnored ? (prev?.stage ?? null) : (patch.stage != null ? patch.stage : (prev?.stage ?? null)),
    progressPct,
    conversationUid: lateActiveIgnored ? (prev?.conversationUid ?? null) : pickNonEmptyStr(patch.conversationUid, prev?.conversationUid),
    ownerId: lateActiveIgnored ? (prev?.ownerId ?? null) : pickNonEmptyStr(patch.ownerId, prev?.ownerId),
    workerId: lateActiveIgnored ? (prev?.workerId ?? null) : pickNonEmptyStr(patch.workerId, prev?.workerId),
    artifact: lateActiveIgnored
      ? (prev?.artifact ?? null)
      : (patch.artifact != null ? patch.artifact : (prev?.artifact ?? null)),
    summaryPayload,
    errorMessage: lateActiveIgnored
      ? (prev?.errorMessage ?? null)
      : (patch.errorMessage != null ? patch.errorMessage : (prev?.errorMessage ?? null)),
    createdAt: lateActiveIgnored ? (prev?.createdAt ?? null) : pickNonEmptyStr(patch.createdAt, prev?.createdAt),
    updatedAt: lateActiveIgnored ? (prev?.updatedAt ?? null) : pickNonEmptyStr(patch.updatedAt, prev?.updatedAt)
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
