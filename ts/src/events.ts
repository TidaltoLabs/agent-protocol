import { normalizeIsoDateTime } from "./_datetime.js";
import { PROTOCOL_SCHEMA } from "./_schema.generated.js";
import { ProtocolValidationError } from "./errors.js";
import type { TurnPhase } from "./phases.js";
import type {
  ArtifactRef,
  HitlFormField,
  HitlKind,
  HitlOption,
  TaskStatus
} from "./tasks.js";

/** SSE v1 合法事件类型白名单（19 类，派生自单一事实源 Schema） */
export const ALLOWED_EVENTS = PROTOCOL_SCHEMA.$defs.SseEventType.enum;

export type SseEventType = (typeof ALLOWED_EVENTS)[number];

/** 回合结束原因 7 枚举常量列表（派生自单一事实源 Schema） */
export const FINISH_REASONS = PROTOCOL_SCHEMA.$defs.FinishReason.enum;

export type FinishReason = (typeof FINISH_REASONS)[number];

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
  maskedColumns?: string[];
  metadata?: Record<string, unknown>;
}

export interface EvidenceMetaPayload extends SsePayloadBase {
  citations?: Array<Record<string, unknown>>;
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
  finishReason: FinishReason;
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

interface JsonSchemaNode {
  type?: string | readonly string[];
  enum?: readonly string[];
  items?: JsonSchemaNode;
  properties?: Record<string, JsonSchemaNode>;
  required?: readonly string[];
  minLength?: number;
  minimum?: number;
  maximum?: number;
  default?: unknown;
  $ref?: string;
  anyOf?: readonly JsonSchemaNode[];
  "x-extraPolicy"?: "allow" | "ignore";
  "x-caseInsensitive"?: boolean;
  "x-calendarDateTime"?: boolean;
}

const SCHEMA_DEFS = PROTOCOL_SCHEMA.$defs as unknown as Record<string, JsonSchemaNode>;
const EVENT_SCHEMAS = (PROTOCOL_SCHEMA.$defs.events as unknown) as Record<SseEventType, JsonSchemaNode>;

function camelToSnake(name: string): string {
  return name.replace(/([A-Z])/g, "_$1").toLowerCase();
}

function buildForbiddenSnakeKeys(schema: JsonSchemaNode): readonly string[] {
  if (!schema.properties) return [];
  const forbidden: string[] = [];
  for (const key of Object.keys(schema.properties)) {
    const snake = camelToSnake(key);
    if (snake !== key) {
      forbidden.push(snake);
    }
  }
  return forbidden;
}

const EVENT_FORBIDDEN_SNAKE: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(EVENT_SCHEMAS).map(([name, schema]) => [name, buildForbiddenSnakeKeys(schema)])
);

const DEF_FORBIDDEN_SNAKE: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(SCHEMA_DEFS)
    .filter(([, schema]) => schema.type === "object" && schema.properties)
    .map(([name, schema]) => [name, buildForbiddenSnakeKeys(schema)])
);

const ENUM_SETS: Record<string, ReadonlySet<string>> = Object.fromEntries(
  Object.entries(SCHEMA_DEFS)
    .filter(([, schema]) => Array.isArray(schema.enum))
    .map(([name, schema]) => [name, new Set<string>(schema.enum)])
);

function defineSafeProperty(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true
  });
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function cloneOwnProps(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    defineSafeProperty(out, key, obj[key]);
  }
  return out;
}

function deepCloneDefault(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map((item) => deepCloneDefault(item));
  }
  if (isPlainObject(val)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(val)) {
      defineSafeProperty(out, key, deepCloneDefault(val[key]));
    }
    return out;
  }
  return val;
}

/**
 * 递归校验 JSON 载荷不含非有限浮点数（NaN/Infinity/-Infinity）、循环引用及非法 JS 类型。
 */
function assertFiniteJsonNumbers(
  value: unknown,
  path = "$",
  seen: WeakSet<object> = new WeakSet(),
  allowUndefined = false
): void {
  if (value === null) return;
  const valType = typeof value;
  if (valType === "undefined") {
    if (allowUndefined) return;
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 禁止包含 undefined 值`);
  }
  if (valType === "number") {
    if (!Number.isFinite(value)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 包含非有限数值: ${String(value)}`);
    }
    return;
  }
  if (valType === "string" || valType === "boolean") {
    return;
  }
  if (valType === "bigint" || valType === "function" || valType === "symbol") {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 包含非法 JSON 类型: ${valType}`);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 存在循环引用`);
    }
    seen.add(value);
    try {
      for (let i = 0; i < value.length; i += 1) {
        assertFiniteJsonNumbers(value[i], `${path}[${i}]`, seen, false);
      }
    } finally {
      seen.delete(value);
    }
    return;
  }
  if (!isPlainObject(value)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 必须为普通 JSON 对象`);
  }
  if (seen.has(value)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${path} 存在循环引用`);
  }
  seen.add(value);
  try {
    for (const key of Object.keys(value)) {
      assertFiniteJsonNumbers(value[key], `${path}.${key}`, seen, true);
    }
  } finally {
    seen.delete(value);
  }
}

function getRefName(ref: string): string {
  return ref.slice("#/$defs/".length);
}

function isNullableSchema(schema: JsonSchemaNode): boolean {
  if (Array.isArray(schema.type)) {
    return schema.type.includes("null");
  }
  if (schema.type === "null") {
    return true;
  }
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf.some((branch) => branch.type === "null");
  }
  // 无 type / $ref / enum / anyOf 的节点表示任意 JSON 值（如 HitlFormField.defaultValue: Any = None）
  return !schema.type && !schema.$ref && !schema.enum && !schema.anyOf;
}

function rejectWireSnakeKeys(
  rec: Record<string, unknown>,
  forbiddenKeys: readonly string[],
  context: string
): void {
  for (const snakeKey of forbiddenKeys) {
    if (Object.hasOwn(rec, snakeKey)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 线缆负载禁止使用 snake_case 字段: ${snakeKey}`);
    }
  }
}

function validateValueBySchema(schema: JsonSchemaNode, value: unknown, context: string): unknown {
  if (schema.$ref) {
    const refName = getRefName(schema.$ref);
    const target = SCHEMA_DEFS[refName];
    if (!target) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 引用了未定义的 Schema: ${schema.$ref}`);
    }
    if (target["x-calendarDateTime"]) {
      return normalizeIsoDateTime(value, context);
    }
    if (target.type === "object" && target.properties) {
      if (!isPlainObject(value)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为 JSON 对象`);
      }
      return validateObjectBySchema(target, value, DEF_FORBIDDEN_SNAKE[refName] ?? [], context);
    }
    if (Array.isArray(target.enum)) {
      if (typeof value !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为字符串枚举`);
      }
      const normalized = target["x-caseInsensitive"] ? value.trim().toLowerCase() : value;
      const validSet = ENUM_SETS[refName];
      if (!validSet || !validSet.has(normalized)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 ${context}: ${String(value)}`);
      }
      return normalized;
    }
    return validateValueBySchema(target, value, context);
  }

  if (Array.isArray(schema.anyOf)) {
    const nonNullBranch = schema.anyOf.find((branch) => branch.type !== "null");
    if (nonNullBranch) {
      return validateValueBySchema(nonNullBranch, value, context);
    }
  }

  if (Array.isArray(schema.enum)) {
    if (typeof value !== "string" || !schema.enum.includes(value)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 ${context}: ${String(value)}`);
    }
    return value;
  }

  const allowedTypes = schema.type === undefined
    ? null
    : Array.isArray(schema.type)
      ? schema.type.filter((t) => t !== "null")
      : [schema.type];

  if (!allowedTypes) {
    assertFiniteJsonNumbers(value, context);
    return value;
  }

  if (allowedTypes.length > 1) {
    // 处理如 evidence_table.rows 元素 ["object", "array"] 的联合类型
    for (const candidate of allowedTypes) {
      if (candidate === "object" && isPlainObject(value)) {
        assertFiniteJsonNumbers(value, context);
        return value;
      }
      if (candidate === "array" && Array.isArray(value)) {
        assertFiniteJsonNumbers(value, context);
        return value;
      }
    }
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `${context} 类型不匹配，期望 ${allowedTypes.join(" | ")}`
    );
  }

  const expectedType = allowedTypes[0];
  switch (expectedType) {
    case "string":
      if (typeof value !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为字符串`);
      }
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为非空字符串`);
      }
      return value;
    case "integer":
      // 语言差异说明：JavaScript JSON.parse 后无法区分 1 与 1.0（Number.isInteger(1.0) === true），
      // 若需在无损层严格区分 JSON 整型与带小数点浮点，须在原始文本层引入词法解析。
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为整数`);
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 >= ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 <= ${schema.maximum}`);
      }
      return value;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为有限数值`);
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 >= ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 <= ${schema.maximum}`);
      }
      return value;
    case "boolean":
      if (typeof value !== "boolean") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为布尔值`);
      }
      return value;
    case "object":
      if (!isPlainObject(value)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为 JSON 对象`);
      }
      assertFiniteJsonNumbers(value, context);
      return value;
    case "array":
      if (!Array.isArray(value)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为数组`);
      }
      if (!schema.items) {
        assertFiniteJsonNumbers(value, context);
        return value;
      }
      return value.map((item, idx) => validateValueBySchema(schema.items as JsonSchemaNode, item, `${context}[${idx}]`));
    default:
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 不支持的 Schema 类型: ${String(expectedType)}`);
  }
}

function validateObjectBySchema(
  schema: JsonSchemaNode,
  raw: Record<string, unknown>,
  forbiddenSnakeKeys: readonly string[],
  context: string
): Record<string, unknown> {
  rejectWireSnakeKeys(raw, forbiddenSnakeKeys, context);

  const props = schema.properties ?? {};
  const requiredKeys = schema.required ?? [];
  const requiredSet = new Set(requiredKeys);

  for (const reqKey of requiredKeys) {
    if (!Object.hasOwn(raw, reqKey) || raw[reqKey] === undefined) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 缺少必填字段: ${reqKey}`);
    }
  }

  const out: Record<string, unknown> = {};
  for (const [propKey, propSchema] of Object.entries(props)) {
    const present = Object.hasOwn(raw, propKey) && raw[propKey] !== undefined;
    if (!present) {
      if (Object.hasOwn(propSchema, "default") && propSchema.default !== null) {
        defineSafeProperty(out, propKey, deepCloneDefault(propSchema.default));
      }
      continue;
    }
    const rawVal = raw[propKey];
    if (rawVal === null) {
      if (isNullableSchema(propSchema) && !requiredSet.has(propKey)) {
        // 顶层及协议子模型的可空字段值为 null 时省略键，与 Python exclude_none=True 对齐
        continue;
      }
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context}.${propKey} 不允许为 null`);
    }
    const validatedVal = validateValueBySchema(propSchema, rawVal, `${context}.${propKey}`);
    defineSafeProperty(out, propKey, validatedVal);
  }

  if (schema["x-extraPolicy"] === "allow") {
    for (const key of Object.keys(raw)) {
      if (Object.hasOwn(props, key)) continue;
      const extraVal = raw[key];
      // 顶层未知扩展键为 null/undefined 时省略，与 Python model_dump(exclude_none=True) 保持一致
      if (extraVal === undefined || extraVal === null) continue;
      assertFiniteJsonNumbers(extraVal, `${context}.${key}`);
      defineSafeProperty(out, key, extraVal);
    }
  }

  return out;
}

function normalizeAndValidateEventRecord(eventName: SseEventType, raw: Record<string, unknown>): SseEventPayload {
  const schema = EVENT_SCHEMAS[eventName];
  const forbidden = EVENT_FORBIDDEN_SNAKE[eventName] ?? [];
  return validateObjectBySchema(schema, raw, forbidden, eventName) as SseEventPayload;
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
  if (!isPlainObject(payload)) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为普通 JSON 对象");
  }
  assertFiniteJsonNumbers(payload);
  const combined = cloneOwnProps(payload);
  defineSafeProperty(combined, "seq", seq);
  const validated = normalizeAndValidateEventRecord(eventName, combined);
  return {
    event: eventName,
    seq,
    payload: validated
  };
}

/**
 * 按 WHATWG §9.2.6 严格解析并校验标准 SSE v1 事件文本帧。
 * 校验顺序：`event` -> `data` JSON（拒收 NaN/Infinity）-> `seq` 正整数 -> `id:` 与 `seq` 一致
 * -> 禁收 `snake_case` -> Schema 强类型校验。
 * 注意：受 JavaScript 数值模型限制，`JSON.parse` 后 `1.0` 与 `1` 等价（`Number.isInteger(1.0) === true`），
 * 这与 Python 严格区分 `int` / `float` 属语言固有差异。
 *
 * @param raw - 原始 SSE 文本块
 * @returns 强类型事件帧对象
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

  if (!ALLOWED_EVENT_SET.has(eventName)) {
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

  const typedEvent = eventName as SseEventType;
  const payload = normalizeAndValidateEventRecord(typedEvent, parsed);

  return {
    event: typedEvent,
    seq: seqVal,
    payload
  };
}

/**
 * 将事件名与载荷序列化为标准 SSE v1 文本帧（附带对称 Schema 校验与状态归一化）。
 *
 * @param eventName - 事件名称
 * @param payload - 包含正整数 seq 的载荷对象
 * @returns 格式化后的 SSE 文本帧
 */
export function formatSseFrame(eventName: SseEventType, payload: SsePayloadBase): string {
  if (!ALLOWED_EVENT_SET.has(eventName)) {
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
  const normalized = normalizeAndValidateEventRecord(eventName, payload);
  return `id: ${seqVal}\nevent: ${eventName}\ndata: ${JSON.stringify(normalized)}\n\n`;
}
