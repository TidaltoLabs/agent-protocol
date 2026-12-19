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

function isNullableSchema(schema: JsonSchemaNode, seenRefs: Set<string> = new Set()): boolean {
  if (schema.$ref) {
    const refName = getRefName(schema.$ref);
    if (seenRefs.has(refName)) return false;
    const target = SCHEMA_DEFS[refName];
    if (!target) return false;
    const nextSeen = new Set(seenRefs);
    nextSeen.add(refName);
    if (!isNullableSchema(target, nextSeen)) return false;
  }
  if (schema.type !== undefined) {
    if (Array.isArray(schema.type)) {
      if (!schema.type.includes("null")) return false;
    } else if (schema.type !== "null") {
      return false;
    }
  }
  if (Array.isArray(schema.enum) && !(schema.enum as readonly unknown[]).includes(null)) {
    return false;
  }
  if (Array.isArray(schema.anyOf) && !schema.anyOf.some((branch) => isNullableSchema(branch, seenRefs))) {
    return false;
  }
  if (
    Array.isArray(schema.oneOf) &&
    schema.oneOf.filter((branch) => isNullableSchema(branch, seenRefs)).length !== 1
  ) {
    return false;
  }
  if (Array.isArray(schema.allOf) && !schema.allOf.every((branch) => isNullableSchema(branch, seenRefs))) {
    return false;
  }
  if (
    schema.properties ||
    schema.additionalProperties !== undefined ||
    schema.items ||
    (Array.isArray(schema.required) && schema.required.length > 0)
  ) {
    return false;
  }
  return true;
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

function mergeSafeProps(
  target: Record<string, unknown>,
  source: Readonly<Record<string, unknown>>,
  onlyMissing = false
): Record<string, unknown> {
  for (const key of Object.keys(source)) {
    if (onlyMissing && Object.hasOwn(target, key)) continue;
    defineSafeProperty(target, key, source[key]);
  }
  return target;
}

function validateValueBySchema(schema: JsonSchemaNode, value: unknown, context: string): unknown {
  const rawInput = value;
  const hasSiblingConstraints =
    Boolean(schema.properties) ||
    schema.additionalProperties !== undefined ||
    Array.isArray(schema.required) ||
    schema.type !== undefined ||
    Array.isArray(schema.enum);
  let normalizedObj: Record<string, unknown> | null = null;
  let hasCompositeResult = false;
  let currentValue: unknown = rawInput;

  if (schema.$ref) {
    const refName = getRefName(schema.$ref);
    const target = SCHEMA_DEFS[refName];
    if (!target) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 引用了未定义的 Schema: ${schema.$ref}`);
    }
    let refResult: unknown;
    if (target["x-calendarDateTime"]) {
      refResult = normalizeIsoDateTime(rawInput, context);
    } else if (target.type === "object" && (target.properties || target.additionalProperties !== undefined)) {
      if (!isPlainObject(rawInput)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为 JSON 对象`);
      }
      refResult = validateObjectBySchema(target, rawInput, DEF_FORBIDDEN_SNAKE[refName] ?? [], context);
    } else if (Array.isArray(target.enum)) {
      if (typeof rawInput !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为字符串枚举`);
      }
      const normalized = target["x-caseInsensitive"] ? rawInput.trim().toLowerCase() : rawInput;
      const validSet = ENUM_SETS[refName];
      if (!validSet || !validSet.has(normalized)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 ${context}: ${String(rawInput)}`);
      }
      refResult = normalized;
    } else {
      refResult = validateValueBySchema(target, rawInput, context);
    }
    if (
      !hasSiblingConstraints &&
      !Array.isArray(schema.allOf) &&
      !Array.isArray(schema.oneOf) &&
      !Array.isArray(schema.anyOf)
    ) {
      return refResult;
    }
    hasCompositeResult = true;
    currentValue = refResult;
    if (isPlainObject(refResult)) {
      normalizedObj = cloneOwnProps(refResult);
    }
  }

  if (Array.isArray(schema.allOf)) {
    let mergedObj: Record<string, unknown> | null = isPlainObject(rawInput) ? (normalizedObj ?? {}) : null;
    let lastResult: unknown = currentValue;
    for (const branch of schema.allOf) {
      const branchRes = validateValueBySchema(branch, rawInput, context);
      lastResult = branchRes;
      if (mergedObj !== null && isPlainObject(branchRes)) {
        mergeSafeProps(mergedObj, branchRes);
      } else {
        mergedObj = null;
      }
    }
    hasCompositeResult = true;
    currentValue = mergedObj ?? lastResult;
    normalizedObj = mergedObj;
    if (!hasSiblingConstraints && !Array.isArray(schema.oneOf) && !Array.isArray(schema.anyOf)) {
      return currentValue;
    }
  }

  if (Array.isArray(schema.oneOf)) {
    let matchedCount = 0;
    let matchedResult: unknown = currentValue;
    for (const branch of schema.oneOf) {
      if (branch.type === "null" && rawInput === null) {
        matchedCount += 1;
        matchedResult = null;
        continue;
      }
      try {
        matchedResult = validateValueBySchema(branch, rawInput, context);
        matchedCount += 1;
      } catch {
        // 仅记录不匹配分支
      }
    }
    if (matchedCount !== 1) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须恰好匹配 oneOf 中的一个分支`);
    }
    hasCompositeResult = true;
    currentValue = matchedResult;
    if (isPlainObject(matchedResult)) {
      normalizedObj = normalizedObj
        ? mergeSafeProps(cloneOwnProps(normalizedObj), matchedResult)
        : cloneOwnProps(matchedResult);
    }
    if (!hasSiblingConstraints && !Array.isArray(schema.anyOf)) {
      return currentValue;
    }
  }

  if (Array.isArray(schema.anyOf)) {
    let matched = false;
    let matchedResult: unknown = currentValue;
    let lastError: unknown = null;
    for (const branch of schema.anyOf) {
      if (branch.type === "null" && rawInput === null) {
        matched = true;
        matchedResult = null;
        break;
      }
      try {
        matchedResult = validateValueBySchema(branch, rawInput, context);
        matched = true;
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!matched) {
      if (
        lastError instanceof ProtocolValidationError &&
        schema.anyOf.filter((branch) => branch.type !== "null").length === 1
      ) {
        throw lastError;
      }
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 未匹配 anyOf 中的任何分支`);
    }
    hasCompositeResult = true;
    currentValue = matchedResult;
    if (isPlainObject(matchedResult)) {
      normalizedObj = normalizedObj
        ? mergeSafeProps(cloneOwnProps(normalizedObj), matchedResult)
        : cloneOwnProps(matchedResult);
    }
    if (!hasSiblingConstraints) {
      return currentValue;
    }
  }

  if (Array.isArray(schema.enum)) {
    if (rawInput === null) {
      if (!(schema.enum as readonly unknown[]).includes(null)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 ${context}: null`);
      }
    } else if (typeof rawInput !== "string" || !schema.enum.includes(rawInput)) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `非法 ${context}: ${String(rawInput)}`);
    }
    if (
      schema.type === undefined &&
      !schema.properties &&
      schema.additionalProperties === undefined &&
      !Array.isArray(schema.required)
    ) {
      return rawInput;
    }
    currentValue = rawInput;
  }

  const mergeCompositeObject = (objRes: Record<string, unknown>): Record<string, unknown> => {
    if (!hasCompositeResult || !normalizedObj) return objRes;
    const allowedProps = schema.properties ?? {};
    for (const key of Object.keys(normalizedObj)) {
      if (Object.hasOwn(objRes, key)) continue;
      if (schema.additionalProperties === false && !Object.hasOwn(allowedProps, key)) continue;
      defineSafeProperty(objRes, key, normalizedObj[key]);
    }
    return objRes;
  };

  if (schema.type !== undefined && rawInput === null) {
    const allowsNull = Array.isArray(schema.type) ? schema.type.includes("null") : schema.type === "null";
    if (!allowsNull) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 不允许为 null`);
    }
    return null;
  }

  const allowedTypes = schema.type === undefined
    ? null
    : Array.isArray(schema.type)
      ? schema.type.filter((t) => t !== "null")
      : [schema.type];

  if (!allowedTypes) {
    if (schema.properties || schema.additionalProperties !== undefined || Array.isArray(schema.required)) {
      if (isPlainObject(rawInput)) {
        // 使用原始对象校验以防组合分支提前裁剪未知键，漏拦 additionalProperties: false
        const objRes = validateObjectBySchema(schema, rawInput, buildForbiddenSnakeKeys(schema), context);
        return mergeCompositeObject(objRes);
      }
      if (schema.properties || schema.additionalProperties !== undefined) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为 JSON 对象`);
      }
    }
    assertFiniteJsonNumbers(currentValue, context);
    return currentValue;
  }

  if (allowedTypes.length > 1) {
    // 完善多类型联合处理（覆盖 object / array / string / integer / number / boolean）
    for (const candidate of allowedTypes) {
      if (candidate === "object" && isPlainObject(rawInput)) {
        if (schema.properties || schema.additionalProperties !== undefined || Array.isArray(schema.required)) {
          const objRes = validateObjectBySchema(schema, rawInput, buildForbiddenSnakeKeys(schema), context);
          return mergeCompositeObject(objRes);
        }
        assertFiniteJsonNumbers(currentValue, context);
        return currentValue;
      }
      if (candidate === "array" && Array.isArray(currentValue)) {
        if (!schema.items) {
          assertFiniteJsonNumbers(currentValue, context);
          return currentValue;
        }
        const itemSchema = schema.items;
        return currentValue.map((item, idx) => validateValueBySchema(itemSchema, item, `${context}[${idx}]`));
      }
      if (candidate === "string" && typeof currentValue === "string") {
        if (schema.minLength !== undefined && currentValue.length < schema.minLength) {
          continue;
        }
        return currentValue;
      }
      if (candidate === "integer" && typeof currentValue === "number" && Number.isInteger(currentValue)) {
        if (
          (schema.minimum !== undefined && currentValue < schema.minimum) ||
          (schema.maximum !== undefined && currentValue > schema.maximum)
        ) {
          continue;
        }
        return currentValue;
      }
      if (candidate === "number" && typeof currentValue === "number" && Number.isFinite(currentValue)) {
        if (
          (schema.minimum !== undefined && currentValue < schema.minimum) ||
          (schema.maximum !== undefined && currentValue > schema.maximum)
        ) {
          continue;
        }
        return currentValue;
      }
      if (candidate === "boolean" && typeof currentValue === "boolean") {
        return currentValue;
      }
    }
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `${context} 类型不匹配，期望 ${allowedTypes.join(" | ")}`
    );
  }

  const expectedType = allowedTypes[0];
  switch (expectedType) {
    case "null":
      if (rawInput !== null) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为 null`);
      }
      return null;
    case "string":
      if (typeof currentValue !== "string") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为字符串`);
      }
      if (schema.minLength !== undefined && currentValue.length < schema.minLength) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为非空字符串`);
      }
      return currentValue;
    case "integer":
      // 语言差异说明：JavaScript JSON.parse 后无法区分 1 与 1.0（Number.isInteger(1.0) === true）
      if (typeof currentValue !== "number" || !Number.isInteger(currentValue)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为整数`);
      }
      if (schema.minimum !== undefined && currentValue < schema.minimum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 >= ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && currentValue > schema.maximum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 <= ${schema.maximum}`);
      }
      return currentValue;
    case "number":
      if (typeof currentValue !== "number" || !Number.isFinite(currentValue)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为有限数值`);
      }
      if (schema.minimum !== undefined && currentValue < schema.minimum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 >= ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && currentValue > schema.maximum) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须 <= ${schema.maximum}`);
      }
      return currentValue;
    case "boolean":
      if (typeof currentValue !== "boolean") {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为布尔值`);
      }
      return currentValue;
    case "object":
      if (!isPlainObject(rawInput)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为 JSON 对象`);
      }
      if (schema.properties || schema.additionalProperties !== undefined || Array.isArray(schema.required)) {
        const objRes = validateObjectBySchema(schema, rawInput, buildForbiddenSnakeKeys(schema), context);
        return mergeCompositeObject(objRes);
      }
      assertFiniteJsonNumbers(currentValue, context);
      return currentValue;
    case "array":
      if (!Array.isArray(currentValue)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为数组`);
      }
      const itemSchema = schema.items;
      if (!itemSchema) {
        assertFiniteJsonNumbers(currentValue, context);
        return currentValue;
      }
      return currentValue.map((item, idx) => validateValueBySchema(itemSchema, item, `${context}[${idx}]`));
    default:
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 不支持的 Schema 类型: ${String(expectedType)}`);
  }
}

export function validateObjectBySchema(
  schema: JsonSchemaNode,
  raw: Readonly<Record<string, unknown>>,
  forbiddenSnakeKeys: readonly string[],
  context: string,
  checkComposites = true
): Record<string, unknown> {
  rejectWireSnakeKeys(raw, forbiddenSnakeKeys, context);

  if (checkComposites) {
    if (Array.isArray(schema.allOf)) {
      for (const branch of schema.allOf) {
        validateValueBySchema(branch, raw, context);
      }
    }
    if (Array.isArray(schema.oneOf)) {
      let matchedCount = 0;
      for (const branch of schema.oneOf) {
        try {
          validateValueBySchema(branch, raw, context);
          matchedCount += 1;
        } catch {
          // 仅计数不匹配分支
        }
      }
      if (matchedCount !== 1) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须恰好匹配 oneOf 中的一个分支`);
      }
    }
    if (Array.isArray(schema.anyOf)) {
      let matched = false;
      for (const branch of schema.anyOf) {
        try {
          validateValueBySchema(branch, raw, context);
          matched = true;
          break;
        } catch {
          // 继续尝试下一个分支
        }
      }
      if (!matched) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 不满足 anyOf 中的任一分支`);
      }
    }
  }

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
      if (isNullableSchema(propSchema)) {
        if (requiredSet.has(propKey)) {
          // 必填但可空字段保留 null 值，避免省略后破坏必填契约
          defineSafeProperty(out, propKey, null);
          continue;
        }
        // 可选可空字段值为 null 时省略键，与 Python exclude_none=True 对齐
        continue;
      }
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context}.${propKey} 不允许为 null`);
    }
    const validatedVal = validateValueBySchema(propSchema, rawVal, `${context}.${propKey}`);
    defineSafeProperty(out, propKey, validatedVal);
  }

  // 显式 additionalProperties: false 严格优先于 x-extraPolicy: "allow"
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(raw)) {
      if (!Object.hasOwn(props, key)) {
        throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 包含未允许的额外字段: ${key}`);
      }
    }
  } else if (schema["x-extraPolicy"] === "allow") {
    for (const key of Object.keys(raw)) {
      if (Object.hasOwn(props, key)) continue;
      const extraVal = raw[key];
      // 顶层未知扩展键为 null/undefined 时省略，与 Python model_dump(exclude_none=True) 保持一致
      if (extraVal === undefined || extraVal === null) continue;
      assertFiniteJsonNumbers(extraVal, `${context}.${key}`);
      defineSafeProperty(out, key, extraVal);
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
