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
  /** 事件级透传元信息，TurnSnapshot 不单独持久化 */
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
  stepIndex?: number | null;
  phase?: string | null;
  category?: string | null;
  summary?: string | null;
  toolName?: string | null;
  latencyMs?: number | null;
  ok?: boolean | null;
  errorCode?: string | null;
  argsSummary?: Record<string, unknown> | null;
  resultSummary?: Record<string, unknown> | null;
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
  /** 事件级透传审计主键元信息，TurnSnapshot 不单独持久化 */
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
const HITL_FIELD_TYPES = new Set(["text", "textarea", "number", "select", "multiselect", "boolean", "date"]);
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

function assertOptionalString(
  rec: Record<string, unknown>,
  field: string,
  eventName: string,
  allowEmpty = true
): void {
  const val = rec[field];
  if (val === undefined || val === null) return;
  if (typeof val !== "string" || (!allowEmpty && val.length === 0)) {
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `${eventName}.${field} 必须为${allowEmpty ? "" : "非空"}字符串或 null`
    );
  }
}

function assertNonNegInteger(rec: Record<string, unknown>, field: string): void {
  const val = rec[field];
  if (typeof val !== "number" || !Number.isInteger(val) || val < 0) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `SSE 负载字段 ${field} 必须为非负整数`);
  }
}

function assertOptionalNonNegInteger(rec: Record<string, unknown>, field: string, eventName: string): void {
  const val = rec[field];
  if (val === undefined || val === null) return;
  if (typeof val !== "number" || !Number.isInteger(val) || val < 0) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${eventName}.${field} 必须为非负整数或 null`);
  }
}

function assertOptionalBoolean(
  rec: Record<string, unknown>,
  field: string,
  eventName: string,
  allowNull = false
): void {
  const val = rec[field];
  if (val === undefined) return;
  if (allowNull && val === null) return;
  if (typeof val !== "boolean") {
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `${eventName}.${field} 必须为布尔值${allowNull ? "或 null" : ""}`
    );
  }
}

function assertPlainObject(val: unknown, field: string): void {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `SSE 负载字段 ${field} 必须为 JSON 对象`);
  }
}

function assertOptionalPlainObject(rec: Record<string, unknown>, field: string, eventName: string): void {
  const val = rec[field];
  if (val === undefined || val === null) return;
  assertPlainObject(val, `${eventName}.${field}`);
}

function assertStringArray(val: unknown, field: string): void {
  if (!Array.isArray(val) || val.some((item) => typeof item !== "string")) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `SSE 负载字段 ${field} 必须为字符串数组`);
  }
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const WIRE_FORBIDDEN_SNAKE_KEYS: Record<SseEventType, readonly string[]> = {
  run_started: ["run_id", "conversation_uid", "resumed_from_seq"],
  thinking_delta: ["step_id", "elapsed_ms"],
  content_delta: [],
  content_reset: [],
  context_compacted: ["before_tokens", "after_tokens", "kept_messages"],
  step_start: [
    "step_id",
    "tool_name",
    "step_index",
    "tool_call_id",
    "args_summary",
    "parent_step_id",
    "subagent_id",
    "subagent_title",
    "is_meta"
  ],
  step_retry: ["step_id", "max_attempts", "reason_code", "reason_text", "fix_hint"],
  step_end: [
    "step_id",
    "latency_ms",
    "error_code",
    "tool_call_id",
    "result_summary",
    "parent_step_id",
    "subagent_id",
    "subagent_title"
  ],
  subagent_step: [
    "parent_step_id",
    "subagent_id",
    "subagent_title",
    "step_id",
    "step_index",
    "tool_name",
    "latency_ms",
    "error_code",
    "args_summary",
    "result_summary"
  ],
  chart: ["chart_id", "chart_type", "diagram_code"],
  custom_artifact: ["artifact_id", "artifact_type", "schema_version"],
  evidence_table: [
    "table_id",
    "total_rows",
    "export_ticket",
    "scope_code",
    "scope_name",
    "masked_columns"
  ],
  evidence_meta: ["sql_trace"],
  hitl_request: [
    "request_id",
    "entity_type",
    "multi_select",
    "initial_values",
    "submit_label",
    "allow_custom_input",
    "custom_input_label",
    "custom_input_placeholder"
  ],
  async_task_created: ["task_uid", "task_type", "summary_payload"],
  async_task_updated: ["task_uid", "progress_pct", "error_message"],
  phase_changed: ["from_phase", "to_phase", "is_subagent", "subagent_id", "timestamp_ms"],
  done: ["finish_reason", "reason_detail", "total_ms", "total_steps", "audit_id"],
  error: ["error_code"]
};

const HITL_FIELD_FORBIDDEN_SNAKE_KEYS = ["field_type", "default_value", "allow_custom"] as const;
const ARTIFACT_REF_FORBIDDEN_SNAKE_KEYS = [
  "artifact_uid",
  "mime_type",
  "size_bytes",
  "storage_key",
  "expires_at",
  "download_url"
] as const;

function rejectWireSnakeKeys(
  rec: Record<string, unknown>,
  forbiddenKeys: readonly string[],
  context: string
): void {
  for (const k of forbiddenKeys) {
    if (Object.prototype.hasOwnProperty.call(rec, k)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 线缆负载禁止使用 snake_case 字段: ${k}`);
    }
  }
}

function validateHitlOption(opt: unknown, context: string): Record<string, unknown> {
  assertPlainObject(opt, context);
  const item = opt as Record<string, unknown>;
  assertString(item, "id", false);
  assertString(item, "label", true);
  assertOptionalString(item, "description", context, true);
  if (item.metadata !== undefined && item.metadata !== null) {
    assertPlainObject(item.metadata, `${context}.metadata`);
  }
  return item;
}

function normalizeAndValidateEventRecord(eventName: SseEventType, raw: Record<string, unknown>): SseEventPayload {
  rejectWireSnakeKeys(raw, WIRE_FORBIDDEN_SNAKE_KEYS[eventName], eventName);
  const rec: Record<string, unknown> = { ...raw };
  switch (eventName) {
    case "run_started":
      assertString(rec, "runId", false);
      assertString(rec, "conversationUid", false);
      assertString(rec, "mode", false);
      assertOptionalNonNegInteger(rec, "resumedFromSeq", "run_started");
      break;
    case "thinking_delta":
      assertString(rec, "delta", true);
      assertOptionalString(rec, "stepId", "thinking_delta", true);
      assertOptionalNonNegInteger(rec, "elapsedMs", "thinking_delta");
      assertOptionalBoolean(rec, "done", "thinking_delta");
      break;
    case "content_delta":
      assertString(rec, "delta", true);
      break;
    case "content_reset":
      assertOptionalString(rec, "reason", "content_reset", true);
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
      assertOptionalString(rec, "stage", "step_start", true);
      assertOptionalNonNegInteger(rec, "stepIndex", "step_start");
      assertOptionalString(rec, "phase", "step_start", true);
      assertOptionalString(rec, "category", "step_start", true);
      assertOptionalString(rec, "toolCallId", "step_start", true);
      assertOptionalPlainObject(rec, "argsSummary", "step_start");
      assertOptionalString(rec, "parentStepId", "step_start", true);
      assertOptionalString(rec, "subagentId", "step_start", true);
      assertOptionalString(rec, "subagentTitle", "step_start", true);
      assertOptionalBoolean(rec, "hidden", "step_start");
      assertOptionalBoolean(rec, "isMeta", "step_start");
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
      if (rec.reasonText === undefined) {
        rec.reasonText = "";
      } else if (typeof rec.reasonText !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "step_retry.reasonText 必须为字符串");
      }
      if (rec.fixHint === undefined) {
        rec.fixHint = "";
      } else if (typeof rec.fixHint !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "step_retry.fixHint 必须为字符串");
      }
      break;
    case "step_end":
      assertString(rec, "stepId", false);
      if (typeof rec.status !== "string" || !STEP_END_STATUSES.has(rec.status)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 step_end.status: ${String(rec.status)}`);
      }
      assertNonNegInteger(rec, "latencyMs");
      assertOptionalString(rec, "summary", "step_end", true);
      assertOptionalString(rec, "errorCode", "step_end", true);
      assertOptionalBoolean(rec, "ok", "step_end", true);
      assertOptionalString(rec, "toolCallId", "step_end", true);
      assertOptionalPlainObject(rec, "resultSummary", "step_end");
      assertOptionalBoolean(rec, "masked", "step_end");
      assertOptionalString(rec, "parentStepId", "step_end", true);
      assertOptionalString(rec, "subagentId", "step_end", true);
      assertOptionalString(rec, "subagentTitle", "step_end", true);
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
      assertOptionalNonNegInteger(rec, "stepIndex", "subagent_step");
      assertOptionalString(rec, "phase", "subagent_step", true);
      assertOptionalString(rec, "category", "subagent_step", true);
      assertOptionalString(rec, "summary", "subagent_step", true);
      assertOptionalString(rec, "toolName", "subagent_step", false);
      assertOptionalNonNegInteger(rec, "latencyMs", "subagent_step");
      assertOptionalBoolean(rec, "ok", "subagent_step", true);
      assertOptionalString(rec, "errorCode", "subagent_step", true);
      assertOptionalPlainObject(rec, "argsSummary", "subagent_step");
      assertOptionalPlainObject(rec, "resultSummary", "subagent_step");
      break;
    case "chart":
      assertString(rec, "chartId", false);
      assertString(rec, "chartType", false);
      assertString(rec, "title", true);
      if (rec.option === undefined) {
        rec.option = {};
      } else {
        assertPlainObject(rec.option, "option");
      }
      assertOptionalString(rec, "diagramCode", "chart", true);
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
      assertOptionalString(rec, "schemaVersion", "custom_artifact", true);
      if (rec.metadata !== undefined) {
        assertPlainObject(rec.metadata, "custom_artifact.metadata");
      }
      break;
    case "evidence_table": {
      assertString(rec, "tableId", false);
      assertString(rec, "title", true);
      assertStringArray(rec.columns, "evidence_table.columns");
      if (!Array.isArray(rec.rows)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "evidence_table 必须包含数组 columns 与 rows");
      }
      for (let i = 0; i < rec.rows.length; i += 1) {
        const row = rec.rows[i];
        if (!row || typeof row !== "object") {
          throw new ProtocolValidationError(
            "INVALID_JSON_PAYLOAD",
            `evidence_table.rows[${i}] 必须为对象或数组`
          );
        }
      }
      assertNonNegInteger(rec, "totalRows");
      assertOptionalBoolean(rec, "truncated", "evidence_table");
      assertOptionalString(rec, "exportTicket", "evidence_table", true);
      assertOptionalString(rec, "scopeCode", "evidence_table", true);
      assertOptionalString(rec, "scopeName", "evidence_table", true);
      if (rec.maskedColumns !== undefined) {
        assertStringArray(rec.maskedColumns, "evidence_table.maskedColumns");
      }
      break;
    }
    case "evidence_meta":
      if (rec.citations !== undefined) {
        if (!Array.isArray(rec.citations)) {
          throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "evidence_meta.citations 必须为数组");
        }
        for (let i = 0; i < rec.citations.length; i += 1) {
          assertPlainObject(rec.citations[i], `evidence_meta.citations[${i}]`);
        }
      }
      assertOptionalPlainObject(rec, "sqlTrace", "evidence_meta");
      if (rec.metadata !== undefined) {
        assertPlainObject(rec.metadata, "evidence_meta.metadata");
      }
      break;
    case "hitl_request": {
      assertString(rec, "requestId", false);
      assertString(rec, "prompt", true);
      if (typeof rec.kind !== "string" || !HITL_KINDS.has(rec.kind)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 hitl_request.kind: ${String(rec.kind)}`);
      }
      assertOptionalString(rec, "entityType", "hitl_request", true);
      if (rec.options === undefined) {
        rec.options = [];
      } else if (!Array.isArray(rec.options)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.options 必须为数组");
      } else {
        rec.options = rec.options.map((opt, idx) => validateHitlOption(opt, `hitl_request.options[${idx}]`));
      }
      if (rec.fields !== undefined) {
        if (!Array.isArray(rec.fields)) {
          throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.fields 必须为数组");
        }
        rec.fields = rec.fields.map((item, idx) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.fields 成员必须为对象");
          }
          const rawField = item as Record<string, unknown>;
          rejectWireSnakeKeys(rawField, HITL_FIELD_FORBIDDEN_SNAKE_KEYS, `hitl_request.fields[${idx}]`);
          const f: Record<string, unknown> = { ...rawField };
          assertString(f, "name", true);
          assertString(f, "label", true);
          if (f.fieldType === undefined) {
            f.fieldType = "text";
          } else if (typeof f.fieldType !== "string" || !HITL_FIELD_TYPES.has(f.fieldType)) {
            throw new ProtocolValidationError(
              "INVALID_JSON_PAYLOAD",
              `非法 hitl_request.fields[${idx}].fieldType: ${String(f.fieldType)}`
            );
          }
          assertOptionalBoolean(f, "required", "hitl_request.fields[]");
          assertOptionalBoolean(f, "allowCustom", "hitl_request.fields[]");
          assertOptionalString(f, "placeholder", `hitl_request.fields[${idx}]`, true);
          assertOptionalString(f, "description", `hitl_request.fields[${idx}]`, true);
          if (f.options !== undefined) {
            if (!Array.isArray(f.options)) {
              throw new ProtocolValidationError(
                "INVALID_JSON_PAYLOAD",
                `hitl_request.fields[${idx}].options 必须为数组`
              );
            }
            f.options = f.options.map((opt, oidx) =>
              validateHitlOption(opt, `hitl_request.fields[${idx}].options[${oidx}]`)
            );
          }
          return f;
        });
      }
      assertOptionalBoolean(rec, "multiSelect", "hitl_request");
      if (rec.initialValues !== undefined) {
        assertPlainObject(rec.initialValues, "initialValues");
      }
      assertOptionalString(rec, "submitLabel", "hitl_request", true);
      if (rec.allowCustomInput === undefined) {
        rec.allowCustomInput = true;
      } else if (typeof rec.allowCustomInput !== "boolean") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "hitl_request.allowCustomInput 必须为布尔值");
      }
      assertOptionalString(rec, "customInputLabel", "hitl_request", true);
      assertOptionalString(rec, "customInputPlaceholder", "hitl_request", true);
      if (rec.metadata !== undefined) {
        assertPlainObject(rec.metadata, "hitl_request.metadata");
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
      if (rec.summaryPayload !== undefined) {
        assertPlainObject(rec.summaryPayload, "async_task_created.summaryPayload");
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
      assertOptionalString(rec, "stage", "async_task_updated", true);
      if (rec.progressPct !== undefined && rec.progressPct !== null) {
        const pct = rec.progressPct;
        if (typeof pct !== "number" || !Number.isInteger(pct) || pct < 0 || pct > 100) {
          throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "async_task_updated.progressPct 必须为 0~100 之间的整数");
        }
      }
      if (rec.artifact !== undefined && rec.artifact !== null) {
        assertPlainObject(rec.artifact, "async_task_updated.artifact");
        const art = rec.artifact as Record<string, unknown>;
        rejectWireSnakeKeys(art, ARTIFACT_REF_FORBIDDEN_SNAKE_KEYS, "async_task_updated.artifact");
        assertString(art, "artifactUid", true);
        assertString(art, "filename", true);
        assertString(art, "mimeType", true);
        assertNonNegInteger(art, "sizeBytes");
        assertString(art, "storageKey", true);
        assertOptionalString(art, "expiresAt", "async_task_updated.artifact", true);
        if (typeof art.expiresAt === "string") {
          const expStr = art.expiresAt.trim();
          if (!ISO_DATE_RE.test(expStr) || Number.isNaN(Date.parse(expStr))) {
            throw new ProtocolValidationError(
              "INVALID_JSON_PAYLOAD",
              `async_task_updated.artifact.expiresAt 必须为合法 ISO-8601 时间字符串: ${art.expiresAt}`
            );
          }
        }
        assertOptionalString(art, "downloadUrl", "async_task_updated.artifact", true);
      }
      assertOptionalString(rec, "errorMessage", "async_task_updated", true);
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
      assertOptionalString(rec, "subagentId", "phase_changed", true);
      assertOptionalNonNegInteger(rec, "timestampMs", "phase_changed");
      if (rec.metadata !== undefined) {
        assertPlainObject(rec.metadata, "metadata");
      }
      break;
    case "done":
      if (typeof rec.finishReason !== "string" || !DONE_REASONS.has(rec.finishReason)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 done.finishReason: ${String(rec.finishReason)}`);
      }
      assertOptionalString(rec, "reasonDetail", "done", true);
      if (rec.usage === undefined) {
        rec.usage = {};
      }
      assertPlainObject(rec.usage, "usage");
      assertOptionalPlainObject(rec, "telemetry", "done");
      assertOptionalNonNegInteger(rec, "totalMs", "done");
      assertOptionalNonNegInteger(rec, "totalSteps", "done");
      assertOptionalNonNegInteger(rec, "auditId", "done");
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

function omitNullishTopLevel(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) {
      out[k] = v;
    }
  }
  return out;
}

/**
 * 仅清理协议顶层及显式协议子模型（HitlOption/HitlFormField/ArtifactRef）自身的 null/undefined 可选键，
 * 绝不递归删除自由业务字典（如 evidence_table.rows / chart.option / custom_artifact.data）中的 null 值。
 */
function stripProtocolNullishProps(eventName: SseEventType, validated: SseEventPayload): Record<string, unknown> {
  const top = omitNullishTopLevel(validated as unknown as Record<string, unknown>);
  if (eventName === "hitl_request") {
    if (Array.isArray(top.options)) {
      top.options = top.options.map((opt) =>
        opt && typeof opt === "object" && !Array.isArray(opt)
          ? omitNullishTopLevel(opt as Record<string, unknown>)
          : opt
      );
    }
    if (Array.isArray(top.fields)) {
      top.fields = top.fields.map((fld) => {
        if (!fld || typeof fld !== "object" || Array.isArray(fld)) return fld;
        const cleanField = omitNullishTopLevel(fld as Record<string, unknown>);
        if (Array.isArray(cleanField.options)) {
          cleanField.options = cleanField.options.map((opt) =>
            opt && typeof opt === "object" && !Array.isArray(opt)
              ? omitNullishTopLevel(opt as Record<string, unknown>)
              : opt
          );
        }
        return cleanField;
      });
    }
  } else if (eventName === "async_task_updated") {
    if (top.artifact && typeof top.artifact === "object" && !Array.isArray(top.artifact)) {
      top.artifact = omitNullishTopLevel(top.artifact as Record<string, unknown>);
    }
  }
  return top;
}

/**
 * 零字符串往返直接构建强类型 SSE v1 事件帧对象（与 Python `build_sse_frame` 对称）。
 *
 * @param seq - 正整数序列号
 * @param eventName - 事件名
 * @param payload - 负载字段（无需重复传 seq）
 * @returns 校验通过的强类型事件帧
 */
export function buildSseFrame(
  seq: number,
  eventName: SseEventType,
  payload: Record<string, unknown>
): SseEventFrame {
  if (!ALLOWED_EVENT_SET.has(eventName)) {
    throw new ProtocolValidationError("UNKNOWN_EVENT_TYPE", `未登记的 SSE 事件类型: ${String(eventName)}`);
  }
  if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1) {
    throw new ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段");
  }
  const validated = normalizeAndValidateEventRecord(eventName, { ...payload, seq });
  return {
    event: eventName,
    seq,
    payload: validated
  };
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
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为非空对象");
  }
  if (typeof payload.seq !== "number" || !Number.isInteger(payload.seq) || payload.seq < 1) {
    throw new ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段");
  }
  const validated = normalizeAndValidateEventRecord(eventName, payload as Record<string, unknown>);
  const normalized = stripProtocolNullishProps(eventName, validated);
  return `id: ${payload.seq}\nevent: ${eventName}\ndata: ${JSON.stringify(normalized)}\n\n`;
}
