import { ProtocolValidationError } from "./errors.js";
import type { ArtifactRef, HitlKind, HitlOption, TaskStatus } from "./tasks.js";

/** SSE v1 合法事件类型白名单 */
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
  "evidence_table",
  "evidence_meta",
  "hitl_request",
  "async_task_created",
  "async_task_updated",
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
  status: "running" | "ok" | "error" | "cached" | "blocked";
  title: string;
  summary?: string | null;
}

export interface ChartArtifactPayload extends SsePayloadBase {
  chartId: string;
  chartType: string;
  title: string;
  option: Record<string, unknown>;
  diagramCode?: string | null;
}

export interface EvidenceTablePayload extends SsePayloadBase {
  tableId: string;
  title: string;
  columns: string[];
  rows: Array<Record<string, unknown> | unknown[]>;
  totalRows: number;
  truncated?: boolean;
  exportTicket?: string | null;
  spaceCode?: string | null;
  spaceName?: string | null;
  maskedColumns?: string[];
  tables?: Array<Record<string, unknown>> | null;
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
  options: HitlOption[];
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

export interface DonePayload extends SsePayloadBase {
  finishReason: "stop" | "max_steps" | "cancelled" | "hitl_paused" | "refused" | "disambiguation_required";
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
  | EvidenceTablePayload
  | EvidenceMetaPayload
  | HitlRequestEventPayload
  | AsyncTaskCreatedPayload
  | AsyncTaskUpdatedPayload
  | DonePayload
  | ErrorPayload;

export interface SseEventFrame {
  event: SseEventType;
  seq: number;
  payload: SseEventPayload;
}

/**
 * 解析并校验标准 SSE v1 事件文本帧。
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

  return {
    event: eventName as SseEventType,
    seq: seqVal,
    payload: record as SseEventPayload
  };
}

/**
 * 将事件名与载荷序列化为标准 SSE v1 文本帧。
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
  return `id: ${payload.seq}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}
