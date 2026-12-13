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

const GUARD_SOURCE_ALIASES: Record<string, GuardSource> = {
  rule: "rule",
  rule_fast_allow: "rule",
  fast_path: "rule",
  safety_lexical: "rule",
  decision_model: "decision_model",
  d3: "decision_model",
  system1_d3: "decision_model",
  system1: "decision_model",
  llm_fallback: "llm_fallback",
  llm: "llm_fallback",
  safety_semantic: "llm_fallback",
  fail_open: "fail_open"
};

/**
 * 将历史或扩展守卫来源别名归一化为标准 `GuardSource`，未命中返回 null。
 */
export function normalizeGuardSource(raw: unknown): GuardSource | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const clean = String(raw).trim().toLowerCase();
  if (!clean) {
    return null;
  }
  return GUARD_SOURCE_ALIASES[clean] ?? null;
}

/**
 * 将历史任务状态别名 `pending` 归一化为标准 `queued`。
 */
export function normalizeTaskStatus(raw: string): TaskStatus {
  const clean = String(raw).trim().toLowerCase();
  if (clean === "pending") {
    return "queued";
  }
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

/**
 * 安全增量合并异步任务状态帧，保留已有上下文非空字段并屏蔽终态后迟到的活跃状态回退。
 */
export function mergeTaskRecord(
  prev: AsyncTaskRecord | undefined | null,
  patch: Partial<Omit<AsyncTaskRecord, "status">> & {
    taskUid?: string;
    status?: TaskStatus | "pending" | string;
  }
): AsyncTaskRecord {
  const taskUid = patch.taskUid ?? prev?.taskUid ?? "";
  if (!taskUid) {
    throw new Error("mergeTaskRecord 需要非空 taskUid");
  }
  const incomingStatus = patch.status !== undefined ? normalizeTaskStatus(patch.status) : (prev?.status ?? "queued");
  // 终态单调保护：已进入终态后，任何异态变更一律冻结保留原终态
  const lateActiveIgnored = Boolean(prev && TERMINAL_TASK_STATUSES.has(prev.status) && incomingStatus !== prev.status);
  const finalStatus: TaskStatus = lateActiveIgnored && prev ? prev.status : incomingStatus;

  const progressPct =
    !lateActiveIgnored && patch.progressPct != null
      ? patch.progressPct
      : finalStatus === "succeeded"
        ? 100
        : (prev?.progressPct ?? 0);

  return {
    taskUid,
    taskType: patch.taskType ?? prev?.taskType ?? "async_job",
    title: patch.title ?? prev?.title ?? taskUid,
    status: finalStatus,
    stage: lateActiveIgnored ? (prev?.stage ?? null) : (patch.stage != null ? patch.stage : (prev?.stage ?? null)),
    progressPct,
    conversationUid: patch.conversationUid ?? prev?.conversationUid,
    ownerId: patch.ownerId ?? prev?.ownerId ?? null,
    workerId: patch.workerId ?? prev?.workerId ?? null,
    artifact: lateActiveIgnored
      ? (prev?.artifact ?? null)
      : (patch.artifact != null ? patch.artifact : (prev?.artifact ?? null)),
    summaryPayload:
      prev?.summaryPayload || patch.summaryPayload
        ? { ...(prev?.summaryPayload ?? {}), ...(patch.summaryPayload ?? {}) }
        : undefined,
    errorMessage: lateActiveIgnored
      ? (prev?.errorMessage ?? null)
      : (patch.errorMessage != null ? patch.errorMessage : (prev?.errorMessage ?? null)),
    createdAt: patch.createdAt ?? prev?.createdAt ?? null,
    updatedAt: patch.updatedAt ?? prev?.updatedAt ?? null
  };
}

export interface DecisionTelemetry {
  system1Ready: boolean;
  guardSource: GuardSource;
  guardLatencyMs: number;
  fastLaneRoute?: string | null;
  subagentRoutingMode?: string | null;
  routedPacks: string[];
  compactedLayers: string[];
  breakerTrippedScopes: string[];
}
