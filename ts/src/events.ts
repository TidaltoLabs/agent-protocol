import {
  assertFiniteJsonNumbers,
  cloneOwnProps,
  defineSafeProperty,
  isPlainObject,
  normalizeAndValidateEventRecord
} from "./_schema-validator.js";
import { ProtocolValidationError } from "./errors.js";
import {
  ALLOWED_EVENTS,
  FINISH_REASONS,
  type AsyncTaskCreatedPayload,
  type AsyncTaskUpdatedPayload,
  type ChartArtifactPayload,
  type ContentDeltaPayload,
  type ContentResetPayload,
  type ContextCompactedPayload,
  type CustomArtifactPayload,
  type DonePayload,
  type DoneUsage,
  type ErrorPayload,
  type EvidenceMetaPayload,
  type EvidenceTablePayload,
  type FinishReason,
  type HitlRequestEventPayload,
  type PhaseChangedPayload,
  type RunStartedPayload,
  type SseEventFrame,
  type SseEventFrameFor,
  type SseEventPayload,
  type SseEventPayloadMap,
  type SseEventType,
  type SsePayloadBase,
  type StepEndPayload,
  type StepRetryPayload,
  type StepStartPayload,
  type SubagentStepPayload,
  type ThinkingDeltaPayload
} from "./event-types.js";

export {
  ALLOWED_EVENTS,
  FINISH_REASONS,
  type AsyncTaskCreatedPayload,
  type AsyncTaskUpdatedPayload,
  type ChartArtifactPayload,
  type ContentDeltaPayload,
  type ContentResetPayload,
  type ContextCompactedPayload,
  type CustomArtifactPayload,
  type DonePayload,
  type DoneUsage,
  type ErrorPayload,
  type EvidenceMetaPayload,
  type EvidenceTablePayload,
  type FinishReason,
  type HitlRequestEventPayload,
  type PhaseChangedPayload,
  type RunStartedPayload,
  type SseEventFrame,
  type SseEventFrameFor,
  type SseEventPayload,
  type SseEventPayloadMap,
  type SseEventType,
  type SsePayloadBase,
  type StepEndPayload,
  type StepRetryPayload,
  type StepStartPayload,
  type SubagentStepPayload,
  type ThinkingDeltaPayload
};

const ALLOWED_EVENT_MAP: ReadonlyMap<string, SseEventType> = new Map(
  ALLOWED_EVENTS.map((ev) => [ev, ev])
);

function createTypedFrame<K extends SseEventType>(
  event: K,
  seq: number,
  payload: SseEventPayloadMap[K]
): SseEventFrameFor<K> {
  return { event, seq, payload };
}

function buildFrameForEvent<K extends SseEventType>(
  event: K,
  seq: number,
  rawPayload: Readonly<Record<string, unknown>>
): SseEventFrameFor<K> {
  const payload = normalizeAndValidateEventRecord(event, rawPayload);
  return createTypedFrame(event, seq, payload);
}

/**
 * 零字符串往返直接构建强类型 SSE v1 事件帧对象（与 Python `build_sse_frame` 对称）。
 *
 * @param seq - 正整数序列号
 * @param eventName - 事件名
 * @param payload - 负载字段（无需重复传 seq）
 * @returns 校验通过的强类型判别联合事件帧
 */
export function buildSseFrame<K extends SseEventType>(
  seq: number,
  eventName: K,
  payload: Omit<SseEventPayloadMap[K], "seq">
): SseEventFrameFor<K>;
export function buildSseFrame(
  seq: number,
  eventName: SseEventType,
  payload: Readonly<Record<string, unknown>>
): SseEventFrame;
export function buildSseFrame(
  seq: number,
  eventName: SseEventType,
  payload: Readonly<Record<string, unknown>>
): SseEventFrame {
  const typedEvent = ALLOWED_EVENT_MAP.get(eventName);
  if (!typedEvent) {
    throw new ProtocolValidationError("UNKNOWN_EVENT_TYPE", `未登记的 SSE 事件类型: ${String(eventName)}`);
  }
  if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1) {
    throw new ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段");
  }
  if (!isPlainObject(payload)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为普通 JSON 对象");
  }
  assertFiniteJsonNumbers(payload);
  const combined = cloneOwnProps(payload);
  defineSafeProperty(combined, "seq", seq);
  return buildFrameForEvent(typedEvent, seq, combined) as SseEventFrame;
}

/**
 * 按 WHATWG §9.2.6 严格解析并校验标准 SSE v1 事件文本帧。
 * 校验顺序：`event` -> `data` JSON（拒收 NaN/Infinity）-> `seq` 正整数 -> `id:` 与 `seq` 一致
 * -> 禁收 `snake_case` -> Schema 强类型校验。
 *
 * @param raw - 原始 SSE 文本块
 * @returns 强类型 19 联判别联合事件帧对象
 */
export function parseSseFrame(raw: string): SseEventFrame {
  if (!raw || typeof raw !== "string") {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧内容为空");
  }

  // 剥离可选前导 BOM，并统一 CRLF / 独立 CR 为 LF
  const cleanedRaw = raw.startsWith("\ufeff") ? raw.slice(1) : raw;
  const normalizedRaw = cleanedRaw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  let eventName = "";
  let lastEventId: string | null = null;
  const dataLines: string[] = [];

  for (const line of normalizedRaw.split("\n")) {
    if (!line || line.startsWith(":")) {
      continue;
    }
    const colonIdx = line.indexOf(":");
    let field: string;
    let value: string;
    if (colonIdx === -1) {
      field = line;
      value = "";
    } else {
      field = line.slice(0, colonIdx);
      value = line.slice(colonIdx + 1);
      // WHATWG §9.2.6：仅剥离冒号后的单个 U+0020 空格，保留额外前导空格
      if (value.startsWith(" ")) {
        value = value.slice(1);
      }
    }
    if (field === "event") {
      eventName = value;
    } else if (field === "data") {
      dataLines.push(value);
    } else if (field === "id" && !value.includes("\u0000")) {
      lastEventId = value;
    }
  }

  const typedEvent = ALLOWED_EVENT_MAP.get(eventName);
  if (!typedEvent) {
    throw new ProtocolValidationError("UNKNOWN_EVENT_TYPE", `未登记的 SSE 事件类型: ${eventName}`);
  }

  if (dataLines.length === 0) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧缺少 data 负载");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(dataLines.join("\n"));
  } catch {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE data 非合法 JSON");
  }

  if (!isPlainObject(parsed)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE data 负载必须为 JSON 对象");
  }

  // 拦截 1e999 等在 JSON.parse 中不报错却溢出为 Infinity 的数值
  assertFiniteJsonNumbers(parsed);

  const seqVal = Object.hasOwn(parsed, "seq") ? parsed.seq : undefined;
  if (typeof seqVal !== "number" || !Number.isInteger(seqVal) || seqVal < 1) {
    throw new ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段");
  }

  if (lastEventId !== null && lastEventId !== String(seqVal)) {
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `SSE id 字段 (${lastEventId}) 与 payload.seq (${seqVal}) 不一致`
    );
  }

  return buildFrameForEvent(typedEvent, seqVal, parsed) as SseEventFrame;
}

/**
 * 将事件名与载荷序列化为标准 SSE v1 文本帧（附带对称 Schema 校验与状态归一化）。
 *
 * @param eventName - 事件名称
 * @param payload - 包含正整数 seq 的载荷对象
 * @returns 格式化后的 SSE 文本帧
 */
export function formatSseFrame<K extends SseEventType>(eventName: K, payload: SseEventPayloadMap[K]): string;
export function formatSseFrame(eventName: SseEventType, payload: SsePayloadBase): string;
export function formatSseFrame(eventName: SseEventType, payload: SsePayloadBase): string {
  const typedEvent = ALLOWED_EVENT_MAP.get(eventName);
  if (!typedEvent) {
    throw new ProtocolValidationError("UNKNOWN_EVENT_TYPE", `未登记的 SSE 事件类型: ${String(eventName)}`);
  }
  if (!isPlainObject(payload)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为普通 JSON 对象");
  }
  assertFiniteJsonNumbers(payload);
  const seqVal = Object.hasOwn(payload, "seq") ? payload.seq : undefined;
  if (typeof seqVal !== "number" || !Number.isInteger(seqVal) || seqVal < 1) {
    throw new ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段");
  }
  const normalized = normalizeAndValidateEventRecord(typedEvent, payload);
  return `id: ${seqVal}\nevent: ${typedEvent}\ndata: ${JSON.stringify(normalized)}\n\n`;
}
