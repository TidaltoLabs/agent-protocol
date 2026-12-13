import { ProtocolValidationError } from "./errors.js";
import { isTurnPhase, type TurnPhase } from "./phases.js";
import {
  normalizeTaskStatus,
  type ArtifactRef,
  type HitlFormField,
  type HitlKind,
  type HitlOption,
  type TaskStatus
} from "./tasks.js";

/** SSE v1 合法事件类型白名单（19 类） */
export const ALLOWED_EVENTS = [
  "run_started",
  "thinking_delta",
  "content_delta",
  "content_reset",
  "context_compacted",
  "step_start",
  "step_retry",
  "step_end",
  "subagent_step",
  "chart",
  "custom_artifact",
  "evidence_table",
  "evidence_meta",
  "hitl_request",
  "async_task_created",
  "async_task_updated",
  "phase_changed",
  "done",
  "error"
] as const;

export type SseEventType = (typeof ALLOWED_EVENTS)[number];

const ALLOWED_EVENT_SET: ReadonlySet<string> = new Set(ALLOWED_EVENTS);

export interface SsePayloadBase {
  seq: number;
  [key: string]: unknown;
}

export interface RunStartedPayload extends SsePayloadBase {
  runId: string;
  conversationUid: string;
  mode: string;
  resumedFromSeq?: number | null;
}

export interface ThinkingDeltaPayload extends SsePayloadBase {
  delta: string;
  stepId?: string | null;
  elapsedMs?: number | null;
  done?: boolean;
}

export interface ContentDeltaPayload extends SsePayloadBase {
  delta: string;
}

export interface ContentResetPayload extends SsePayloadBase {
  reason?: string | null;
}

export interface ContextCompactedPayload extends SsePayloadBase {
  beforeTokens: number;
  afterTokens: number;
  keptMessages?: number;
}

export interface StepStartPayload extends SsePayloadBase {
  stepId: string;
  toolName: string;
  title: string;
  stage?: string | null;
  stepIndex?: number | null;
  phase?: string | null;
  category?: string | null;
  toolCallId?: string | null;
  argsSummary?: Record<string, unknown> | null;
  parentStepId?: string | null;
  subagentId?: string | null;
  subagentTitle?: string | null;
  hidden?: boolean;
  isMeta?: boolean;
}

export interface StepRetryPayload extends SsePayloadBase {
  stepId: string;
  attempt: number;
  maxAttempts: number;
  reasonCode: string;
  reasonText?: string;
  fixHint?: string;
}

export interface StepEndPayload extends SsePayloadBase {
  stepId: string;
  status: "ok" | "error" | "cached" | "blocked" | "warn";
  latencyMs: number;
  summary?: string | null;
  errorCode?: string | null;
  ok?: boolean | null;
  toolCallId?: string | null;
  resultSummary?: Record<string, unknown> | null;
  masked?: boolean;
  parentStepId?: string | null;
  subagentId?: string | null;
  subagentTitle?: string | null;
}

export interface SubagentStepPayload extends SsePayloadBase {
  parentStepId: string;
  subagentId: string;
  subagentTitle: string;
  stepId: string;
  status: "running" | "ok" | "error" | "cached" | "blocked" | "warn";
  title: string;
  summary?: string | null;
  toolName?: string | null;
  latencyMs?: number | null;
  ok?: boolean | null;
  errorCode?: string | null;
  argsSummary?: Record<string, unknown> | null;
}

export interface ChartArtifactPayload extends SsePayloadBase {
  chartId: string;
  chartType: string;
  title: string;
  option: Record<string, unknown>;
  diagramCode?: string | null;
}

export interface CustomArtifactPayload extends SsePayloadBase {
  artifactId: string;
  artifactType: string;
  title: string;
  mode: "replace" | "merge" | "append";
  data: Record<string, unknown>;
  schemaVersion?: string | null;
  metadata?: Record<string, unknown>;
}

export interface EvidenceTablePayload extends SsePayloadBase {
  tableId: string;
  title: string;
  columns: string[];
  rows: Array<Record<string, unknown> | unknown[]>;
  totalRows: number;
  truncated?: boolean;
  exportTicket?: string | null;
  scopeCode?: string | null;
  scopeName?: string | null;
  /** @deprecated 请优先读取 `scopeCode`；解析时自动兼容归一。 */
  spaceCode?: string | null;
  /** @deprecated 请优先读取 `scopeName`；解析时自动兼容归一。 */
  spaceName?: string | null;
  maskedColumns?: string[];
}

export interface EvidenceMetaPayload extends SsePayloadBase {
  citations?: Array<Record<string, unknown>>;
  sqlTrace?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}

export interface HitlRequestEventPayload extends SsePayloadBase {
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

export interface AsyncTaskCreatedPayload extends SsePayloadBase {
  taskUid: string;
  taskType: string;
  title: string;
  status: TaskStatus;
  summaryPayload?: Record<string, unknown>;
}

export interface AsyncTaskUpdatedPayload extends SsePayloadBase {
  taskUid: string;
  status: TaskStatus;
  stage?: string | null;
  progressPct?: number | null;
  artifact?: ArtifactRef | null;
  errorMessage?: string | null;
}

export interface PhaseChangedPayload extends SsePayloadBase {
  fromPhase: TurnPhase;
  toPhase: TurnPhase;
  step?: number;
  reason?: string;
  isSubagent?: boolean;
  subagentId?: string | null;
  timestampMs?: number | null;
  metadata?: Record<string, unknown>;
}

export interface DonePayload extends SsePayloadBase {
  finishReason:
    | "stop"
    | "max_steps"
    | "cancelled"
    | "hitl_paused"
    | "refused"
    | "disambiguation_required"
    | "circuit_breaker";
  reasonDetail?: string | null;
  usage: Record<string, unknown>;
  telemetry?: Record<string, unknown> | null;
  totalMs?: number | null;
  totalSteps?: number | null;
  auditId?: number | null;
}

export interface ErrorPayload extends SsePayloadBase {
  errorCode: string;
  message: string;
  retryable: boolean;
}

export type SseEventPayload =
  | RunStartedPayload
  | ThinkingDeltaPayload
  | ContentDeltaPayload
  | ContentResetPayload
  | ContextCompactedPayload
  | StepStartPayload
  | StepRetryPayload
  | StepEndPayload
  | SubagentStepPayload
  | ChartArtifactPayload
  | CustomArtifactPayload
  | EvidenceTablePayload
  | EvidenceMetaPayload
  | HitlRequestEventPayload
  | AsyncTaskCreatedPayload
  | AsyncTaskUpdatedPayload
  | PhaseChangedPayload
  | DonePayload
  | ErrorPayload;

export interface SseEventFrame {
  event: SseEventType;
  seq: number;
  payload: SseEventPayload;
}

const STEP_END_STATUSES = new Set(["ok", "error", "cached", "blocked", "warn"]);
const SUBAGENT_STEP_STATUSES = new Set(["running", "ok", "error", "cached", "blocked", "warn"]);
const CUSTOM_ARTIFACT_MODES = new Set(["replace", "merge", "append"]);
const HITL_KINDS = new Set(["clarification", "disambiguation", "approval", "form"]);
const DONE_REASONS = new Set([
  "stop",
  "max_steps",
  "cancelled",
  "hitl_paused",
  "refused",
  "disambiguation_required",
  "circuit_breaker"
]);

function assertString(rec: Record<string, unknown>, field: string, allowEmpty = true): void {
  const val = rec[field];
  if (typeof val !== "string" || (!allowEmpty && val.length === 0)) {
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `SSE 负载字段 ${field} 必须为${allowEmpty ? "" : "非空"}字符串`
    );
  }
}

function assertNonNegInteger(rec: Record<string, unknown>, field: string): void {
  const val = rec[field];
  if (typeof val !== "number" || !Number.isInteger(val) || val < 0) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `SSE 负载字段 ${field} 必须为非负整数`);
  }
}

function assertPlainObject(val: unknown, field: string): void {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `SSE 负载字段 ${field} 必须为 JSON 对象`);
  }
}

function normalizeAndValidateEventRecord(eventName: SseEventType, raw: Record<string, unknown>): SseEventPayload {
  const rec: Record<string, unknown> = { ...raw };
  switch (eventName) {
    case "run_started":
      assertString(rec, "runId", false);
      assertString(rec, "conversationUid", false);
      assertString(rec, "mode", false);
      break;
    case "thinking_delta":
    case "content_delta":
      assertString(rec, "delta", true);
      break;
    case "content_reset":
      break;
    case "context_compacted":
      assertNonNegInteger(rec, "beforeTokens");
      assertNonNegInteger(rec, "afterTokens");
      if (rec.keptMessages !== undefined) {
        assertNonNegInteger(rec, "keptMessages");
      }
      break;
    case "step_start":
      assertString(rec, "stepId", false);
      assertString(rec, "toolName", false);
      assertString(rec, "title", false);
      if (rec.isMeta === undefined && rec.is_meta !== undefined) {
        rec.isMeta = rec.is_meta;
        delete rec.is_meta;
      }
      if (rec.hidden !== undefined) {
        if (typeof rec.hidden !== "boolean") {
          throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "step_start.hidden 必须为布尔值");
        }
      }
      if (rec.isMeta !== undefined) {
        if (typeof rec.isMeta !== "boolean") {
          throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "step_start.isMeta 必须为布尔值");
        }
      }
      break;
    case "step_retry":
      assertString(rec, "stepId", false);
      assertString(rec, "reasonCode", false);
      if (typeof rec.attempt !== "number" || !Number.isInteger(rec.attempt) || rec.attempt < 1) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "step_retry.attempt 必须为正整数");
      }
      if (typeof rec.maxAttempts !== "number" || !Number.isInteger(rec.maxAttempts) || rec.maxAttempts < 1) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "step_retry.maxAttempts 必须为正整数");
      }
      break;
    case "step_end":
      assertString(rec, "stepId", false);
      if (typeof rec.status !== "string" || !STEP_END_STATUSES.has(rec.status)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 step_end.status: ${String(rec.status)}`);
      }
      assertNonNegInteger(rec, "latencyMs");
      break;
    case "subagent_step":
      assertString(rec, "parentStepId", false);
      assertString(rec, "subagentId", false);
      assertString(rec, "subagentTitle", false);
      assertString(rec, "stepId", false);
      assertString(rec, "title", false);
      if (typeof rec.status !== "string" || !SUBAGENT_STEP_STATUSES.has(rec.status)) {
        throw new ProtocolValidationError(
          "INVALID_JSON_PAYLOAD",
          `非法 subagent_step.status: ${String(rec.status)}`
        );
      }
      if (rec.toolName === undefined && rec.tool_name !== undefined) {
        rec.toolName = rec.tool_name;
      }
      if (rec.latencyMs === undefined && rec.latency_ms !== undefined) {
        rec.latencyMs = rec.latency_ms;
      }
      if (rec.errorCode === undefined && rec.error_code !== undefined) {
        rec.errorCode = rec.error_code;
      }
      if (rec.argsSummary === undefined && rec.args_summary !== undefined) {
        rec.argsSummary = rec.args_summary;
      }
      if (rec.toolName !== undefined && rec.toolName !== null) {
        assertString(rec, "toolName", false);
      }
      if (rec.latencyMs !== undefined && rec.latencyMs !== null) {
        assertNonNegInteger(rec, "latencyMs");
      }
      if (rec.ok !== undefined && rec.ok !== null && typeof rec.ok !== "boolean") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "subagent_step.ok 必须为布尔值");
      }
      if (rec.errorCode !== undefined && rec.errorCode !== null) {
        assertString(rec, "errorCode", true);
      }
      if (rec.argsSummary !== undefined && rec.argsSummary !== null) {
        assertPlainObject(rec.argsSummary, "argsSummary");
      }
      break;
    case "chart":
      assertString(rec, "chartId", false);
      assertString(rec, "chartType", false);
      assertString(rec, "title", true);
      if (rec.option !== undefined) {
        assertPlainObject(rec.option, "option");
      }
      break;
    case "custom_artifact":
      assertString(rec, "artifactId", false);
      assertString(rec, "artifactType", false);
      if (rec.title === undefined) {
        rec.title = "";
      } else {
        assertString(rec, "title", true);
      }
      if (rec.mode === undefined) {
        rec.mode = "replace";
      } else if (typeof rec.mode !== "string" || !CUSTOM_ARTIFACT_MODES.has(rec.mode)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 custom_artifact.mode: ${String(rec.mode)}`);
      }
      if (rec.data === undefined) {
        rec.data = {};
      } else {
        assertPlainObject(rec.data, "data");
      }
      break;
    case "evidence_table": {
      assertString(rec, "tableId", false);
      assertString(rec, "title", true);
      if (!Array.isArray(rec.columns) || !Array.isArray(rec.rows)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "evidence_table 必须包含数组 columns 与 rows");
      }
      assertNonNegInteger(rec, "totalRows");
      const sc = rec.scopeCode ?? rec.spaceCode;
      const sn = rec.scopeName ?? rec.spaceName;
      if (sc !== undefined && rec.scopeCode === undefined) rec.scopeCode = sc;
      if (sn !== undefined && rec.scopeName === undefined) rec.scopeName = sn;
      delete rec.spaceCode;
      delete rec.spaceName;
      delete rec.tables;
      break;
    }
    case "evidence_meta":
      if (rec.citations !== undefined && !Array.isArray(rec.citations)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "evidence_meta.citations 必须为数组");
      }
      break;
    case "hitl_request": {
      assertString(rec, "requestId", false);
      assertString(rec, "prompt", true);
      if (typeof rec.kind !== "string" || !HITL_KINDS.has(rec.kind)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 hitl_request.kind: ${String(rec.kind)}`);
      }
      const meta =
        rec.metadata && typeof rec.metadata === "object" && !Array.isArray(rec.metadata)
          ? (rec.metadata as Record<string, unknown>)
          : null;
      if ((!Array.isArray(rec.options) || rec.options.length === 0) && meta && Array.isArray(meta.candidates)) {
        const knownKeys = new Set(["id", "code", "value", "label", "name", "title", "description"]);
        rec.options = meta.candidates
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
          .map((item, idx) => {
            const id = String(item.id ?? item.code ?? item.value ?? `opt_${idx + 1}`);
            const label = String(item.label ?? item.name ?? item.title ?? id);
            const extra: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(item)) {
              if (!knownKeys.has(k)) {
                extra[k] = v;
              }
            }
            return {
              id,
              label,
              ...(item.description !== undefined ? { description: String(item.description) } : {}),
              ...(Object.keys(extra).length > 0 ? { metadata: extra } : {})
            };
          });
      }
      if (!Array.isArray(rec.options)) {
        rec.options = [];
      }
      if (rec.entityType === undefined && meta && typeof meta.entityType === "string") {
        rec.entityType = meta.entityType;
      }
      if (rec.fields !== undefined) {
        if (!Array.isArray(rec.fields)) {
          throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.fields 必须为数组");
        }
        rec.fields = rec.fields.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.fields 成员必须为对象");
          }
          const f = { ...(item as Record<string, unknown>) };
          if (f.fieldType === undefined && f.field_type !== undefined) {
            f.fieldType = f.field_type;
            delete f.field_type;
          }
          if (f.defaultValue === undefined && f.default_value !== undefined) {
            f.defaultValue = f.default_value;
            delete f.default_value;
          }
          if (f.allowCustom === undefined && f.allow_custom !== undefined) {
            f.allowCustom = f.allow_custom;
            delete f.allow_custom;
          }
          if (f.allowCustom !== undefined && typeof f.allowCustom !== "boolean") {
            throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.fields[].allowCustom 必须为布尔值");
          }
          return f;
        });
      }
      if (rec.initialValues !== undefined) {
        assertPlainObject(rec.initialValues, "initialValues");
      }
      if (rec.allowCustomInput === undefined && rec.allow_custom_input !== undefined) {
        rec.allowCustomInput = rec.allow_custom_input;
        delete rec.allow_custom_input;
      }
      if (rec.allowCustomInput === undefined) {
        rec.allowCustomInput = true;
      } else if (typeof rec.allowCustomInput !== "boolean") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.allowCustomInput 必须为布尔值");
      }
      if (rec.customInputLabel === undefined && rec.custom_input_label !== undefined) {
        rec.customInputLabel = rec.custom_input_label;
        delete rec.custom_input_label;
      }
      if (
        rec.customInputLabel !== undefined &&
        rec.customInputLabel !== null &&
        typeof rec.customInputLabel !== "string"
      ) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.customInputLabel 必须为字符串或 null");
      }
      if (rec.customInputPlaceholder === undefined && rec.custom_input_placeholder !== undefined) {
        rec.customInputPlaceholder = rec.custom_input_placeholder;
        delete rec.custom_input_placeholder;
      }
      if (
        rec.customInputPlaceholder !== undefined &&
        rec.customInputPlaceholder !== null &&
        typeof rec.customInputPlaceholder !== "string"
      ) {
        throw new ProtocolValidationError(
          "INVALID_JSON_PAYLOAD",
          "hitl_request.customInputPlaceholder 必须为字符串或 null"
        );
      }
      break;
    }
    case "async_task_created":
      assertString(rec, "taskUid", false);
      assertString(rec, "taskType", false);
      assertString(rec, "title", true);
      if (typeof rec.status !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "async_task_created.status 缺失");
      }
      try {
        rec.status = normalizeTaskStatus(rec.status);
      } catch (err) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", (err as Error).message);
      }
      break;
    case "async_task_updated":
      assertString(rec, "taskUid", false);
      if (typeof rec.status !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "async_task_updated.status 缺失");
      }
      try {
        rec.status = normalizeTaskStatus(rec.status);
      } catch (err) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", (err as Error).message);
      }
      if (rec.progressPct !== undefined && rec.progressPct !== null) {
        const pct = rec.progressPct;
        if (typeof pct !== "number" || !Number.isInteger(pct) || pct < 0 || pct > 100) {
          throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "async_task_updated.progressPct 必须为 0~100 之间的整数");
        }
      }
      break;
    case "phase_changed":
      if (!isTurnPhase(rec.fromPhase)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 phase_changed.fromPhase: ${String(rec.fromPhase)}`);
      }
      if (!isTurnPhase(rec.toPhase)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 phase_changed.toPhase: ${String(rec.toPhase)}`);
      }
      if (rec.step === undefined) {
        rec.step = 0;
      } else {
        assertNonNegInteger(rec, "step");
      }
      if (rec.reason !== undefined && typeof rec.reason !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "phase_changed.reason 必须为字符串");
      }
      if (rec.isSubagent !== undefined && typeof rec.isSubagent !== "boolean") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "phase_changed.isSubagent 必须为布尔值");
      }
      if (rec.subagentId !== undefined && rec.subagentId !== null && typeof rec.subagentId !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "phase_changed.subagentId 必须为字符串或 null");
      }
      if (rec.timestampMs !== undefined && rec.timestampMs !== null) {
        assertNonNegInteger(rec, "timestampMs");
      }
      if (rec.metadata !== undefined) {
        assertPlainObject(rec.metadata, "metadata");
      }
      break;
    case "done":
      if (typeof rec.finishReason !== "string" || !DONE_REASONS.has(rec.finishReason)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 done.finishReason: ${String(rec.finishReason)}`);
      }
      if (rec.usage === undefined) {
        rec.usage = {};
      }
      assertPlainObject(rec.usage, "usage");
      break;
    case "error":
      assertString(rec, "errorCode", false);
      assertString(rec, "message", true);
      if (rec.retryable === undefined) {
        rec.retryable = false;
      } else if (typeof rec.retryable !== "boolean") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "error.retryable 必须为布尔值");
      }
      break;
  }
  return rec as SseEventPayload;
}

/**
 * 解析并校验标准 SSE v1 事件文本帧（对称执行 19 类事件必填字段与枚举校验）。
 *
 * @param raw - 原始 SSE 文本块
 * @returns 强类型事件帧对象
 */
export function parseSseFrame(raw: string): SseEventFrame {
  if (!raw || typeof raw !== "string") {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧内容为空");
  }

  let eventName = "";
  const dataLines: string[] = [];

  for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (!ALLOWED_EVENT_SET.has(eventName)) {
    throw new ProtocolValidationError("UNKNOWN_EVENT_TYPE", `未登记的 SSE 事件类型: ${eventName}`);
  }

  if (dataLines.length === 0) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧缺少 data 负载");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(dataLines.join("\n").trim());
  } catch {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE data 非合法 JSON");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE data 负载必须为 JSON 对象");
  }

  const record = parsed as Record<string, unknown>;
  const seqVal = record.seq;
  if (typeof seqVal !== "number" || !Number.isInteger(seqVal) || seqVal < 1) {
    throw new ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段");
  }

  const typedEvent = eventName as SseEventType;
  const payload = normalizeAndValidateEventRecord(typedEvent, record);

  return {
    event: typedEvent,
    seq: seqVal,
    payload
  };
}

/**
 * 将事件名与载荷序列化为标准 SSE v1 文本帧（附带对称契约校验与状态归一化）。
 *
 * @param eventName - 事件名称
 * @param payload - 包含正整数 seq 的载荷对象
 * @returns 格式化后的 SSE 文本帧
 */
export function formatSseFrame(eventName: SseEventType, payload: SsePayloadBase): string {
  if (!ALLOWED_EVENT_SET.has(eventName)) {
    throw new ProtocolValidationError("UNKNOWN_EVENT_TYPE", `未登记的 SSE 事件类型: ${eventName}`);
  }
  if (typeof payload.seq !== "number" || !Number.isInteger(payload.seq) || payload.seq < 1) {
    throw new ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段");
  }
  const normalized = normalizeAndValidateEventRecord(eventName, payload as Record<string, unknown>);
  return `id: ${payload.seq}\nevent: ${eventName}\ndata: ${JSON.stringify(normalized)}\n\n`;
}
