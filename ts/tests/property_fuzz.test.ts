import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { normalizeIsoDateTime } from "../src/_datetime.js";
import {
  ALLOWED_EVENTS,
  ALLOWED_TRANSITIONS,
  FINISH_REASONS,
  ProtocolValidationError,
  TASK_STATUSES,
  TERMINAL_TASK_STATUSES,
  TERMINAL_TURN_PHASES,
  TOOL_RESULT_KINDS,
  TURN_PHASES,
  buildSseFrame,
  formatSseFrame,
  isAllowedTransition,
  mergeTaskRecord,
  parseSseFrame,
  validateTransition,
  type CanonicalMessage,
  type ContentBlock,
  type SseEventType,
  type TurnPhase
} from "../src/index.js";

const safeTextArb = fc.string({ maxLength: 40 });
const idArb = fc
  .stringOf(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"), {
    minLength: 1,
    maxLength: 16
  });
const jsonPrimitiveArb = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer({ min: -10000, max: 10000 }),
  fc.double({ noNaN: true, noDefaultInfinity: true }).map((n) => (Object.is(n, -0) ? 0 : n)),
  fc.string({ maxLength: 24 })
);
const jsonDictArb = fc.dictionary(idArb, jsonPrimitiveArb, { maxKeys: 4 });

function eventPayloadArb(eventName: SseEventType): fc.Arbitrary<Record<string, unknown>> {
  const seq = fc.integer({ min: 1, max: 10000 });
  switch (eventName) {
    case "run_started":
      return fc.record({ seq, runId: idArb, conversationUid: idArb, mode: idArb });
    case "thinking_delta":
      return fc.record({
        seq,
        delta: safeTextArb,
        elapsedMs: fc.integer({ min: 0, max: 10000 }),
        done: fc.boolean(),
        signature: safeTextArb
      });
    case "content_delta":
      return fc.record({ seq, delta: safeTextArb });
    case "content_reset":
      return fc.record({ seq, reason: safeTextArb });
    case "context_compacted":
      return fc.record({
        seq,
        beforeTokens: fc.integer({ min: 0, max: 100000 }),
        afterTokens: fc.integer({ min: 0, max: 100000 }),
        keptMessages: fc.integer({ min: 0, max: 100 })
      });
    case "step_start":
      return fc.record({
        seq,
        stepId: idArb,
        toolName: idArb,
        title: idArb,
        hidden: fc.boolean(),
        isMeta: fc.boolean(),
        stepIndex: fc.integer({ min: 0, max: 20 })
      });
    case "step_retry":
      return fc.record({
        seq,
        stepId: idArb,
        attempt: fc.integer({ min: 1, max: 5 }),
        maxAttempts: fc.integer({ min: 1, max: 5 }),
        reasonCode: idArb,
        reasonText: safeTextArb,
        fixHint: safeTextArb
      });
    case "step_end":
      return fc.record({
        seq,
        stepId: idArb,
        status: fc.constantFrom("ok", "error", "cached", "blocked", "warn"),
        latencyMs: fc.integer({ min: 0, max: 60000 }),
        summary: safeTextArb,
        ok: fc.boolean(),
        masked: fc.boolean(),
        resultSummary: jsonDictArb
      });
    case "subagent_step":
      return fc.record({
        seq,
        parentStepId: idArb,
        subagentId: idArb,
        subagentTitle: idArb,
        stepId: idArb,
        status: fc.constantFrom("running", "ok", "error", "cached", "blocked", "warn"),
        title: idArb,
        latencyMs: fc.integer({ min: 0, max: 10000 }),
        ok: fc.boolean()
      });
    case "chart":
      return fc.record({
        seq,
        chartId: idArb,
        chartType: idArb,
        title: safeTextArb,
        option: jsonDictArb
      });
    case "custom_artifact":
      return fc.record({
        seq,
        artifactId: idArb,
        artifactType: idArb,
        title: safeTextArb,
        mode: fc.constantFrom("replace", "merge", "append"),
        data: jsonDictArb,
        metadata: jsonDictArb
      });
    case "evidence_table":
      return fc.record({
        seq,
        tableId: idArb,
        title: safeTextArb,
        columns: fc.array(safeTextArb, { maxLength: 3 }),
        rows: fc.array(fc.array(jsonPrimitiveArb, { maxLength: 3 }), { maxLength: 3 }),
        totalRows: fc.integer({ min: 0, max: 100 }),
        truncated: fc.boolean(),
        maskedColumns: fc.array(safeTextArb, { maxLength: 2 }),
        metadata: jsonDictArb
      });
    case "evidence_meta":
      return fc.record({
        seq,
        citations: fc.array(jsonDictArb, { maxLength: 2 }),
        metadata: jsonDictArb
      });
    case "hitl_request":
      return fc.record({
        seq,
        requestId: idArb,
        kind: fc.constantFrom("clarification", "disambiguation", "approval", "form"),
        prompt: safeTextArb,
        options: fc.array(fc.record({ id: idArb, label: safeTextArb, metadata: jsonDictArb }), { maxLength: 2 }),
        allowCustomInput: fc.boolean(),
        multiSelect: fc.boolean(),
        metadata: jsonDictArb
      });
    case "async_task_created":
      return fc.record({
        seq,
        taskUid: idArb,
        taskType: idArb,
        title: safeTextArb,
        status: fc.constantFrom(...TASK_STATUSES),
        summaryPayload: jsonDictArb
      });
    case "async_task_updated":
      return fc.record({
        seq,
        taskUid: idArb,
        status: fc.constantFrom(...TASK_STATUSES),
        stage: safeTextArb,
        progressPct: fc.integer({ min: 0, max: 100 }),
        errorMessage: safeTextArb
      });
    case "phase_changed": {
      const nonTerminal = TURN_PHASES.filter((p) => ALLOWED_TRANSITIONS[p].size > 0);
      return fc.constantFrom(...nonTerminal).chain((fromPhase) =>
        fc.record({
          seq,
          fromPhase: fc.constant(fromPhase),
          toPhase: fc.constantFrom(...Array.from(ALLOWED_TRANSITIONS[fromPhase])),
          step: fc.integer({ min: 0, max: 10 }),
          reason: safeTextArb,
          isSubagent: fc.boolean(),
          metadata: jsonDictArb
        })
      );
    }
    case "done":
      return fc.record({
        seq,
        finishReason: fc.constantFrom(...FINISH_REASONS),
        usage: fc.record({
          promptTokens: fc.integer({ min: 0, max: 10000 }),
          completionTokens: fc.integer({ min: 0, max: 10000 }),
          totalTokens: fc.integer({ min: 0, max: 20000 }),
          cachedTokens: fc.integer({ min: 0, max: 10000 }),
          reasoningTokens: fc.integer({ min: 0, max: 10000 })
        }),
        reasonDetail: safeTextArb,
        totalMs: fc.integer({ min: 0, max: 60000 })
      });
    case "error":
      return fc.record({
        seq,
        errorCode: idArb,
        message: safeTextArb,
        retryable: fc.boolean()
      });
  }
}

const contentBlockArb: fc.Arbitrary<ContentBlock> = fc.oneof(
  fc.record({ type: fc.constant("text" as const), text: safeTextArb }),
  fc.record({ type: fc.constant("thinking" as const), thinking: safeTextArb, signature: fc.option(safeTextArb, { nil: undefined }) }),
  fc.record({
    type: fc.constant("tool_call" as const),
    callId: idArb,
    name: idArb,
    arguments: jsonDictArb,
    signature: fc.option(safeTextArb, { nil: undefined })
  }),
  fc.record({
    type: fc.constant("tool_result" as const),
    callId: idArb,
    name: idArb,
    content: safeTextArb,
    isError: fc.boolean(),
    resultKind: fc.option(fc.constantFrom(...TOOL_RESULT_KINDS), { nil: undefined })
  }),
  fc.record({
    type: fc.constant("image" as const),
    url: fc.option(safeTextArb, { nil: undefined }),
    mimeType: fc.constantFrom("image/png", "image/jpeg", "image/webp")
  }),
  fc.record({
    type: fc.constant("artifact_ref" as const),
    taskUid: idArb,
    taskType: idArb,
    title: safeTextArb,
    status: fc.constantFrom(...TASK_STATUSES)
  })
);

describe("基于 fast-check 的协议属性模糊测试", () => {
  it("任意合法 seq 与 delta 的 content_delta 帧应无损往返", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10000 }), fc.string({ maxLength: 200 }), (seq, delta) => {
        const wire = formatSseFrame("content_delta", { seq, delta });
        const parsed = parseSseFrame(wire);
        expect(parsed.event).toBe("content_delta");
        expect(parsed.seq).toBe(seq);
        expect(parsed.payload).toEqual({ seq, delta });
      }),
      { numRuns: 60 }
    );
  });

  it("全 19 类 SSE v1 事件随机合法帧经 format -> parse -> build 往返均应稳定等价", () => {
    const anyEventArb = fc.constantFrom(...ALLOWED_EVENTS).chain((ev) =>
      eventPayloadArb(ev).map((payload) => ({ event: ev, payload }))
    );
    fc.assert(
      fc.property(anyEventArb, ({ event, payload }) => {
        const wireOnce = formatSseFrame(event, payload as { seq: number; [k: string]: unknown });
        const parsedOnce = parseSseFrame(wireOnce);
        expect(parsedOnce.event).toBe(event);
        expect(parsedOnce.seq).toBe(payload.seq);

        const wireTwice = formatSseFrame(parsedOnce.event, parsedOnce.payload);
        const parsedTwice = parseSseFrame(wireTwice);
        expect(parsedTwice).toEqual(parsedOnce);

        const { seq: seqVal, ...rest } = parsedOnce.payload;
        const rebuilt = buildSseFrame(seqVal, parsedOnce.event, rest);
        expect(rebuilt).toEqual(parsedOnce);
      }),
      { numRuns: 120 }
    );
  });

  it("CanonicalMessage 与全部 6 类 ContentBlock（含 resultKind）JSON 往返应无损", () => {
    const msgArb: fc.Arbitrary<CanonicalMessage> = fc.record({
      id: fc.option(idArb, { nil: undefined }),
      role: fc.constantFrom("system" as const, "user" as const, "assistant" as const, "tool" as const),
      blocks: fc.array(contentBlockArb, { maxLength: 8 }),
      metadata: jsonDictArb
    });
    fc.assert(
      fc.property(msgArb, (msg) => {
        const roundtrip = JSON.parse(JSON.stringify(msg)) as CanonicalMessage;
        expect(roundtrip.role).toBe(msg.role);
        expect(roundtrip.blocks.length).toBe(msg.blocks.length);
        for (let i = 0; i < msg.blocks.length; i += 1) {
          const orig = msg.blocks[i];
          const back = roundtrip.blocks[i];
          expect(back?.type).toBe(orig?.type);
          if (orig?.type === "tool_result") {
            if (orig.resultKind === undefined) {
              expect(Object.hasOwn(back ?? {}, "resultKind")).toBe(false);
            } else {
              expect((back as { resultKind?: unknown }).resultKind).toBe(orig.resultKind);
            }
          }
        }
      }),
      { numRuns: 80 }
    );
  });

  it("随机合法 phase_changed 跃迁流须通过 validateTransition 且终态不可再出边", () => {
    const walkArb = fc.array(fc.nat({ max: 100 }), { minLength: 1, maxLength: 10 }).map((picks) => {
      let current: TurnPhase = "ingress";
      const edges: Array<{ fromPhase: TurnPhase; toPhase: TurnPhase; step: number }> = [];
      for (let i = 0; i < picks.length; i += 1) {
        const nexts = Array.from(ALLOWED_TRANSITIONS[current]);
        if (nexts.length === 0) break;
        const toPhase = nexts[picks[i]! % nexts.length]!;
        edges.push({ fromPhase: current, toPhase, step: i });
        current = toPhase;
      }
      return edges;
    });

    fc.assert(
      fc.property(walkArb, (edges) => {
        for (let i = 0; i < edges.length; i += 1) {
          const edge = edges[i]!;
          expect(isAllowedTransition(edge.fromPhase, edge.toPhase)).toBe(true);
          expect(() => validateTransition(edge.fromPhase, edge.toPhase)).not.toThrow();
          const wire = formatSseFrame("phase_changed", {
            seq: i + 1,
            fromPhase: edge.fromPhase,
            toPhase: edge.toPhase,
            step: edge.step
          });
          const parsed = parseSseFrame(wire);
          expect(parsed.event).toBe("phase_changed");
          if (parsed.event === "phase_changed") {
            expect(parsed.payload.fromPhase).toBe(edge.fromPhase);
            expect(parsed.payload.toPhase).toBe(edge.toPhase);
          }
          if (i > 0) {
            expect(edge.fromPhase).toBe(edges[i - 1]!.toPhase);
          }
        }
        const last = edges[edges.length - 1]!;
        if (TERMINAL_TURN_PHASES.has(last.toPhase)) {
          for (const target of TURN_PHASES) {
            expect(isAllowedTransition(last.toPhase, target)).toBe(false);
          }
        }
      }),
      { numRuns: 80 }
    );
  });

  it("任意非有限浮点数均应被 formatSseFrame 拒绝", () => {
    const nonFinite = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    fc.assert(
      fc.property(nonFinite, (badNum) => {
        expect(() =>
          formatSseFrame("chart", {
            seq: 1,
            chartId: "c1",
            chartType: "line",
            title: "t",
            option: { v: badNum }
          })
        ).toThrow(ProtocolValidationError);
      })
    );
  });

  it("同终态重放进度必须严格单调不倒退且 succeeded 恒锁 100", () => {
    const termArb = fc.constantFrom(...Array.from(TERMINAL_TASK_STATUSES));
    fc.assert(
      fc.property(
        termArb,
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (termStatus, prevPct, newPct) => {
          const prev = mergeTaskRecord(null, { taskUid: "t_fc", status: termStatus, progressPct: prevPct });
          const next = mergeTaskRecord(prev, { taskUid: "t_fc", status: termStatus, progressPct: newPct });
          expect(next.status).toBe(termStatus);
          if (termStatus === "succeeded") {
            expect(next.progressPct).toBe(100);
          } else {
            expect(next.progressPct).toBe(Math.max(prevPct, newPct));
          }
        }
      ),
      { numRuns: 60 }
    );
  });

  it("合法 UTC 日期时间规范化应幂等", () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date("1970-01-01T00:00:00.000Z"), max: new Date("2100-12-31T23:59:59.999Z") }),
        (d) => {
          const once = normalizeIsoDateTime(d.toISOString(), "dt");
          const twice = normalizeIsoDateTime(once, "dt");
          expect(twice).toBe(once);
        }
      ),
      { numRuns: 60 }
    );
  });
});
