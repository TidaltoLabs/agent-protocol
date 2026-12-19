import { describe, expect, it } from "vitest";
import { validateObjectBySchema } from "../src/_schema-validator.js";
import {
  ProtocolValidationError,
  buildSseFrame,
  citationSignature,
  formatSseFrame,
  mergeCitations,
  parseSseFrame,
  type CanonicalMessage,
  type SseEventFrame,
  type SseEventPayloadMap,
  type TurnAuditRecord,
  type TurnUsage
} from "../src/index.js";

function extractSummary(frame: SseEventFrame): string {
  switch (frame.event) {
    case "run_started":
      return `run:${frame.payload.runId}`;
    case "thinking_delta":
      return `think:${frame.payload.delta}:${frame.payload.signature ?? ""}`;
    case "content_delta":
      return `content:${frame.payload.delta}`;
    case "content_reset":
      return `reset:${frame.payload.reason ?? ""}`;
    case "context_compacted":
      return `compact:${frame.payload.beforeTokens}->${frame.payload.afterTokens}`;
    case "step_start":
      return `start:${frame.payload.stepId}`;
    case "step_retry":
      return `retry:${frame.payload.attempt}/${frame.payload.maxAttempts}`;
    case "step_end":
      return `end:${frame.payload.stepId}:${frame.payload.status}`;
    case "subagent_step":
      return `sub:${frame.payload.subagentId}:${frame.payload.stepId}`;
    case "chart":
      return `chart:${frame.payload.chartId}`;
    case "custom_artifact":
      return `art:${frame.payload.artifactId}:${frame.payload.mode}`;
    case "evidence_table":
      return `tbl:${frame.payload.tableId}`;
    case "evidence_meta":
      return `meta:${frame.payload.citations?.length ?? 0}`;
    case "hitl_request":
      return `hitl:${frame.payload.requestId}:${frame.payload.fields?.[0]?.metadata?.rows ?? ""}`;
    case "async_task_created":
      return `tnew:${frame.payload.taskUid}`;
    case "async_task_updated":
      return `tupd:${frame.payload.taskUid}:${frame.payload.status}`;
    case "phase_changed":
      return `phase:${frame.payload.fromPhase}->${frame.payload.toPhase}`;
    case "done":
      return `done:${frame.payload.finishReason}:${frame.payload.usage.reasoningTokens ?? 0}`;
    case "error":
      return `err:${frame.payload.errorCode}`;
  }
}

describe("M34a TypeScript 判别联合、新增字段与引用去重", () => {
  it("SseEventFrame 19 联判别联合与 SseEventPayloadMap 支持零 as 收窄", () => {
    const startFrame = buildSseFrame(1, "run_started", {
      runId: "r_1",
      conversationUid: "c_1",
      mode: "default"
    });
    const runPayload: SseEventPayloadMap["run_started"] = startFrame.payload;
    expect(runPayload.runId).toBe("r_1");
    expect(extractSummary(startFrame)).toBe("run:r_1");

    const thinking = buildSseFrame(2, "thinking_delta", { delta: "思考", signature: "sig_1" });
    expect(extractSummary(thinking)).toBe("think:思考:sig_1");

    const done = buildSseFrame(3, "done", {
      finishReason: "stop",
      usage: { promptTokens: 100, completionTokens: 50, reasoningTokens: 18 }
    });
    expect(extractSummary(done)).toBe("done:stop:18");

    const hitl = parseSseFrame(
      formatSseFrame("hitl_request", {
        seq: 4,
        requestId: "h_meta",
        kind: "form",
        prompt: "补充说明",
        options: [],
        fields: [{ name: "note", label: "说明", fieldType: "textarea", metadata: { rows: 4 } }]
      })
    );
    expect(extractSummary(hitl)).toBe("hitl:h_meta:4");
  });

  it("HitlFormField.metadata、done.usage.reasoningTokens 与签名校验", () => {
    expect(() =>
      parseSseFrame(
        'id: 1\nevent: hitl_request\ndata: {"seq":1,"requestId":"h","kind":"form","prompt":"p","fields":[{"name":"n","label":"l","metadata":null}]}\n\n'
      )
    ).toThrow(ProtocolValidationError);

    for (const badFrame of [
      'id: 2\nevent: done\ndata: {"seq":2,"finishReason":"stop","usage":{"reasoningTokens":-1}}\n\n',
      'id: 3\nevent: done\ndata: {"seq":3,"finishReason":"stop","usage":{"reasoningTokens":true}}\n\n',
      'id: 4\nevent: done\ndata: {"seq":4,"finishReason":"stop","usage":{"reasoning_tokens":5}}\n\n',
      'id: 5\nevent: done\ndata: {"seq":5,"finishReason":"stop","usage":{"cacheHitPct":-1}}\n\n'
    ]) {
      expect(() => parseSseFrame(badFrame)).toThrow(ProtocolValidationError);
    }

    const msg: CanonicalMessage = {
      role: "assistant",
      blocks: [{ type: "tool_call", callId: "c1", name: "sql", arguments: {}, signature: "sig_tool" }]
    };
    const usage: TurnUsage = { promptTokens: 1, completionTokens: 2, totalTokens: 3, cachedTokens: 0, reasoningTokens: 4 };
    const audit: TurnAuditRecord = {
      runId: "r1",
      conversationUid: "c1",
      userId: "u1",
      mode: "default",
      status: "succeeded",
      totalSteps: 1,
      toolCallCount: 0,
      subagentCount: 0,
      latencyMs: 10,
      promptTokens: 1,
      completionTokens: 2,
      totalTokens: 3,
      cachedTokens: 0,
      reasoningTokens: 4,
      system1Ready: true,
      guardLatencyMs: 0,
      compactedLayers: [],
      trippedScopes: [],
      telemetry: {}
    };
    expect(msg.blocks[0]?.type).toBe("tool_call");
    expect(usage.reasoningTokens).toBe(4);
    expect(audit.reasoningTokens).toBe(4);
  });

  it("mergeCitations 按嵌套规范化 JSON 签名去重追加并保持首次出现顺序", () => {
    const sigA = citationSignature({ id: "c1", meta: { b: 2, a: 1 } });
    const sigB = citationSignature({ meta: { a: 1, b: 2 }, id: "c1" });
    expect(sigA).toBe(sigB);

    const merged = mergeCitations(
      [{ id: "c1", label: "A" }],
      [
        { label: "A", id: "c1" },
        { id: "c2", label: "B" },
        { id: "c2", label: "B" }
      ]
    );
    expect(merged).toEqual([
      { id: "c1", label: "A" },
      { id: "c2", label: "B" }
    ]);

    // 循环引用、非有限数值与 undefined 属性均须拒绝，避免碰撞
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => citationSignature(cyclic)).toThrow(ProtocolValidationError);
    expect(() => citationSignature({ score: Number.NaN })).toThrow(ProtocolValidationError);
    expect(() => citationSignature({ score: Number.POSITIVE_INFINITY })).toThrow(ProtocolValidationError);
    expect(() => citationSignature({ a: 1, b: undefined })).toThrow(ProtocolValidationError);

    // DAG 非循环共享对象必须放行
    const shared = { k: 1 };
    expect(citationSignature({ a: shared, b: shared })).toBe('{"a":{"k":1},"b":{"k":1}}');
  });

  it("validateObjectBySchema 严格拒绝 additionalProperties: false 未知键并支持多类型联合", () => {
    const strictSchema = {
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: {
        name: { type: "string" },
        val: { type: ["integer", "string", "boolean"] }
      }
    };
    expect(validateObjectBySchema(strictSchema, { name: "ok", val: 42 }, [], "strict")).toEqual({
      name: "ok",
      val: 42
    });
    expect(validateObjectBySchema(strictSchema, { name: "ok", val: "text" }, [], "strict")).toEqual({
      name: "ok",
      val: "text"
    });
    expect(validateObjectBySchema(strictSchema, { name: "ok", val: true }, [], "strict")).toEqual({
      name: "ok",
      val: true
    });
    expect(() => validateObjectBySchema(strictSchema, { name: "ok", extra: 1 }, [], "strict")).toThrow(
      ProtocolValidationError
    );
    expect(() => validateObjectBySchema(strictSchema, { name: "ok", val: [] }, [], "strict")).toThrow(
      ProtocolValidationError
    );

    const mapSchema = {
      type: "object",
      additionalProperties: { type: "integer", minimum: 0 }
    };
    expect(validateObjectBySchema(mapSchema, { count: 3 }, [], "map")).toEqual({ count: 3 });
    expect(() => validateObjectBySchema(mapSchema, { count: -1 }, [], "map")).toThrow(ProtocolValidationError);

    const nullableMapSchema = {
      type: "object",
      additionalProperties: { type: ["string", "null"] }
    };
    expect(validateObjectBySchema(nullableMapSchema, { a: "ok", b: null }, [], "nullableMap")).toEqual({
      a: "ok",
      b: null
    });

    const compositeSchema = {
      type: "object",
      additionalProperties: false,
      properties: {
        choice: {
          oneOf: [
            { type: "object", additionalProperties: false, properties: { a: { type: "string" } }, required: ["a"] },
            { type: "object", additionalProperties: false, properties: { b: { type: "integer" } }, required: ["b"] }
          ]
        },
        combo: {
          allOf: [
            { type: "object", properties: { x: { type: "string" } }, required: ["x"] },
            { type: "object", properties: { y: { type: "integer" } }, required: ["y"] }
          ]
        }
      }
    };
    expect(
      validateObjectBySchema(compositeSchema, { choice: { a: "hi" }, combo: { x: "ok", y: 1 } }, [], "comp")
    ).toEqual({ choice: { a: "hi" }, combo: { x: "ok", y: 1 } });
    expect(() =>
      validateObjectBySchema(compositeSchema, { choice: { a: "hi", b: 2 } }, [], "comp")
    ).toThrow(ProtocolValidationError);
    expect(() =>
      validateObjectBySchema(compositeSchema, { combo: { x: "ok" } }, [], "comp")
    ).toThrow(ProtocolValidationError);
  });

  it("citationSignature 对 __proto__ 字面量键不发生碰撞", () => {
    const withProto = JSON.parse('{"__proto__":{"a":1}}') as Record<string, unknown>;
    const empty = {};
    expect(citationSignature(withProto)).not.toBe(citationSignature(empty));
  });

  it("validateObjectBySchema 组合 Schema 语义：anyOf 多分支与 null、oneOf/allOf 可空、required 可空、allOf+additionalProperties:false 与优先级", () => {
    // 1. anyOf 真正的 some 分支尝试（含数组中 null 与多非 null 分支）
    const anyOfSchema = {
      type: "object",
      properties: {
        mixed: {
          type: "array",
          items: { anyOf: [{ type: "string" }, { type: "integer" }, { type: "null" }] }
        }
      }
    };
    expect(validateObjectBySchema(anyOfSchema, { mixed: ["a", 1, null] }, [], "anyOf")).toEqual({
      mixed: ["a", 1, null]
    });
    expect(() => validateObjectBySchema(anyOfSchema, { mixed: [true] }, [], "anyOf")).toThrow(ProtocolValidationError);

    // 2. isNullableSchema 覆盖 oneOf / allOf 且 required + nullable 值为 null 时放行并保留 null
    const nullableSchema = {
      type: "object",
      required: ["oneOfNull", "allOfNull"],
      properties: {
        oneOfNull: { oneOf: [{ type: "string" }, { type: "null" }] },
        oneOfDupNull: { oneOf: [{ type: "null" }, { type: "null" }] },
        allOfNull: { allOf: [{ type: ["string", "null"] }, { type: ["integer", "null"] }] },
        allOfNonNull: { allOf: [{ type: ["string", "null"] }, { type: "string" }] }
      }
    };
    expect(
      validateObjectBySchema(nullableSchema, { oneOfNull: null, allOfNull: null }, [], "nullable")
    ).toEqual({ oneOfNull: null, allOfNull: null });
    expect(() =>
      validateObjectBySchema(nullableSchema, { oneOfNull: null, allOfNull: null, oneOfDupNull: null }, [], "nullable")
    ).toThrow(ProtocolValidationError);
    expect(() =>
      validateObjectBySchema(nullableSchema, { oneOfNull: null, allOfNull: null, allOfNonNull: null }, [], "nullable")
    ).toThrow(ProtocolValidationError);

    // 3. allOf 结合 additionalProperties: false 严格拦截未知键（不被子分支提前裁剪）
    const allOfStrictSchema = {
      type: "object",
      properties: {
        combo: {
          allOf: [
            { type: "object", properties: { x: { type: "string" } }, required: ["x"] },
            { type: "object", properties: { y: { type: "integer" } }, required: ["y"] }
          ],
          properties: { x: { type: "string" }, y: { type: "integer" } },
          additionalProperties: false
        }
      }
    };
    expect(validateObjectBySchema(allOfStrictSchema, { combo: { x: "ok", y: 2 } }, [], "allOfStrict")).toEqual({
      combo: { x: "ok", y: 2 }
    });
    expect(() =>
      validateObjectBySchema(allOfStrictSchema, { combo: { x: "ok", y: 2, extra: 9 } }, [], "allOfStrict")
    ).toThrow(ProtocolValidationError);

    // 4. 显式 additionalProperties: false 严格优先于 x-extraPolicy: "allow"
    const prioritySchema = {
      type: "object",
      properties: { name: { type: "string" } },
      additionalProperties: false,
      "x-extraPolicy": "allow" as const
    };
    expect(validateObjectBySchema(prioritySchema, { name: "ok" }, [], "prio")).toEqual({ name: "ok" });
    expect(() => validateObjectBySchema(prioritySchema, { name: "ok", extra: 1 }, [], "prio")).toThrow(
      ProtocolValidationError
    );

    // 5. anyOf + 同级 required 不跳过同级约束
    const siblingAnyOfSchema = {
      type: "object",
      properties: {
        obj: {
          anyOf: [{ type: "object", properties: { a: { type: "string" } } }, { type: "null" }],
          required: ["a"]
        }
      }
    };
    expect(validateObjectBySchema(siblingAnyOfSchema, { obj: { a: "ok" } }, [], "sibAnyOf")).toEqual({
      obj: { a: "ok" }
    });
    expect(() => validateObjectBySchema(siblingAnyOfSchema, { obj: {} }, [], "sibAnyOf")).toThrow(
      ProtocolValidationError
    );
  });
});
