import { normalizeIsoDateTime } from "./_datetime.js";
import { PROTOCOL_SCHEMA } from "./_schema.generated.js";
import { ProtocolValidationError } from "./errors.js";
import type { SseEventPayloadMap, SseEventType } from "./event-types.js";

interface JsonSchemaNode {
  readonly type?: string | readonly string[];
  readonly enum?: readonly string[];
  readonly items?: JsonSchemaNode;
  readonly properties?: Readonly<Record<string, JsonSchemaNode>>;
  readonly required?: readonly string[];
  readonly minLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly default?: unknown;
  readonly $ref?: string;
  readonly anyOf?: readonly JsonSchemaNode[];
  readonly oneOf?: readonly JsonSchemaNode[];
  readonly allOf?: readonly JsonSchemaNode[];
  readonly additionalProperties?: boolean | JsonSchemaNode;
  readonly "x-extraPolicy"?: "allow" | "ignore";
  readonly "x-caseInsensitive"?: boolean;
  readonly "x-calendarDateTime"?: boolean;
}

const SCHEMA_DEFS: Readonly<Record<string, JsonSchemaNode>> = PROTOCOL_SCHEMA.$defs as unknown as Record<
  string,
  JsonSchemaNode
>;
const EVENT_SCHEMAS: Readonly<Record<SseEventType, JsonSchemaNode>> = PROTOCOL_SCHEMA.$defs
  .events as unknown as Record<SseEventType, JsonSchemaNode>;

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

const EVENT_FORBIDDEN_SNAKE: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(EVENT_SCHEMAS).map(([name, schema]) => [name, buildForbiddenSnakeKeys(schema)])
);

const DEF_FORBIDDEN_SNAKE: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(SCHEMA_DEFS)
    .filter(([, schema]) => schema.type === "object" && schema.properties)
    .map(([name, schema]) => [name, buildForbiddenSnakeKeys(schema)])
);

const ENUM_SETS: Readonly<Record<string, ReadonlySet<string>>> = Object.fromEntries(
  Object.entries(SCHEMA_DEFS)
    .filter(([, schema]) => Array.isArray(schema.enum))
    .map(([name, schema]) => [name, new Set<string>(schema.enum)])
);

export function defineSafeProperty(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true
  });
}

export function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

export function cloneOwnProps(obj: Readonly<Record<string, unknown>>): Record<string, unknown> {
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
export function assertFiniteJsonNumbers(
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
  rec: Readonly<Record<string, unknown>>,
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
    if (target.type === "object" && (target.properties || target.additionalProperties !== undefined)) {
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

  if (Array.isArray(schema.allOf)) {
    const rawValue = value;
    let mergedObj: Record<string, unknown> | null = isPlainObject(rawValue) ? {} : null;
    let lastResult: unknown = rawValue;
    for (const branch of schema.allOf) {
      const branchRes = validateValueBySchema(branch, rawValue, context);
      lastResult = branchRes;
      if (mergedObj !== null && isPlainObject(branchRes)) {
        for (const [k, v] of Object.entries(branchRes)) {
          defineSafeProperty(mergedObj, k, v);
        }
      } else {
        mergedObj = null;
      }
    }
    const combined = mergedObj ?? lastResult;
    if (!schema.properties && schema.additionalProperties === undefined && schema.type === undefined && !schema.oneOf && !schema.anyOf && !schema.enum) {
      return combined;
    }
    value = combined;
  }

  if (Array.isArray(schema.oneOf)) {
    let matchedCount = 0;
    let matchedResult: unknown = value;
    for (const branch of schema.oneOf) {
      if (branch.type === "null" && value === null) {
        matchedCount += 1;
        matchedResult = null;
        continue;
      }
      try {
        matchedResult = validateValueBySchema(branch, value, context);
        matchedCount += 1;
      } catch {
        // 仅记录不匹配分支
      }
    }
    if (matchedCount !== 1) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须恰好匹配 oneOf 中的一个分支`);
    }
    if (!schema.properties && schema.additionalProperties === undefined && schema.type === undefined && !schema.anyOf && !schema.enum) {
      return matchedResult;
    }
    value = matchedResult;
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
    if (schema.properties || schema.additionalProperties !== undefined) {
      if (!isPlainObject(value)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为 JSON 对象`);
      }
      return validateObjectBySchema(schema, value, buildForbiddenSnakeKeys(schema), context);
    }
    assertFiniteJsonNumbers(value, context);
    return value;
  }

  if (allowedTypes.length > 1) {
    // 完善多类型联合处理（覆盖 object / array / string / integer / number / boolean）
    for (const candidate of allowedTypes) {
      if (candidate === "object" && isPlainObject(value)) {
        if (schema.properties || schema.additionalProperties !== undefined) {
          return validateObjectBySchema(schema, value, buildForbiddenSnakeKeys(schema), context);
        }
        assertFiniteJsonNumbers(value, context);
        return value;
      }
      if (candidate === "array" && Array.isArray(value)) {
        if (!schema.items) {
          assertFiniteJsonNumbers(value, context);
          return value;
        }
        const itemSchema = schema.items;
        return value.map((item, idx) => validateValueBySchema(itemSchema, item, `${context}[${idx}]`));
      }
      if (candidate === "string" && typeof value === "string") {
        if (schema.minLength !== undefined && value.length < schema.minLength) {
          continue;
        }
        return value;
      }
      if (candidate === "integer" && typeof value === "number" && Number.isInteger(value)) {
        if (
          (schema.minimum !== undefined && value < schema.minimum) ||
          (schema.maximum !== undefined && value > schema.maximum)
        ) {
          continue;
        }
        return value;
      }
      if (candidate === "number" && typeof value === "number" && Number.isFinite(value)) {
        if (
          (schema.minimum !== undefined && value < schema.minimum) ||
          (schema.maximum !== undefined && value > schema.maximum)
        ) {
          continue;
        }
        return value;
      }
      if (candidate === "boolean" && typeof value === "boolean") {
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
      // 语言差异说明：JavaScript JSON.parse 后无法区分 1 与 1.0（Number.isInteger(1.0) === true）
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
      if (schema.properties || schema.additionalProperties !== undefined) {
        return validateObjectBySchema(schema, value, buildForbiddenSnakeKeys(schema), context);
      }
      assertFiniteJsonNumbers(value, context);
      return value;
    case "array":
      if (!Array.isArray(value)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为数组`);
      }
      const itemSchema = schema.items;
      if (!itemSchema) {
        assertFiniteJsonNumbers(value, context);
        return value;
      }
      return value.map((item, idx) => validateValueBySchema(itemSchema, item, `${context}[${idx}]`));
    default:
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 不支持的 Schema 类型: ${String(expectedType)}`);
  }
}

export function validateObjectBySchema(
  schema: JsonSchemaNode,
  raw: Readonly<Record<string, unknown>>,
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
  } else if (schema.additionalProperties === false) {
    for (const key of Object.keys(raw)) {
      if (!Object.hasOwn(props, key)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 包含未允许的额外字段: ${key}`);
      }
    }
  } else if (isPlainObject(schema.additionalProperties)) {
    for (const key of Object.keys(raw)) {
      if (Object.hasOwn(props, key)) continue;
      const extraVal = raw[key];
      if (extraVal === undefined) continue;
      if (extraVal === null && isNullableSchema(schema.additionalProperties)) {
        defineSafeProperty(out, key, null);
        continue;
      }
      const validatedExtra = validateValueBySchema(schema.additionalProperties, extraVal, `${context}.${key}`);
      defineSafeProperty(out, key, validatedExtra);
    }
  }

  return out;
}

export function normalizeAndValidateEventRecord<K extends SseEventType>(
  eventName: K,
  raw: Readonly<Record<string, unknown>>
): SseEventPayloadMap[K] {
  const schema = EVENT_SCHEMAS[eventName];
  const forbidden = EVENT_FORBIDDEN_SNAKE[eventName] ?? [];
  return validateObjectBySchema(schema, raw, forbidden, eventName) as SseEventPayloadMap[K];
}
