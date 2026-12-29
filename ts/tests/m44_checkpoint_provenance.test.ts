import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PROTOCOL_SCHEMA } from "../src/_schema.generated.js";
import {
  ProtocolValidationError,
  buildSseFrame,
  formatSseFrame,
  mergeTaskRecord,
  parseSseFrame,
  type AsyncTaskRecord,
  type DecisionTelemetry,
  type TurnAuditRecord,
  type TurnSnapshot
} from "../src/index.js";

const PROVENANCE_KEYS = ["runtimeKey", "checkpointId", "checkpointSha"] as const;

describe("v1.3 M44a TypeScript Checkpoint 溯源三字段契约校验", () => {
  it("Schema 中 run_started 与 done 均精确登记三个可选可空字符串字段", () => {
    for (const eventName of ["run_started", "done"] as const) {
      const eventSchema = PROTOCOL_SCHEMA.$defs.events[eventName];
      for (const key of PROVENANCE_KEYS) {
        expect(eventSchema.properties[key]).toEqual({
          type: ["string", "null"],
          default: null
        });
      }
      expect(eventSchema.required).not.toContain("runtimeKey");
      expect(eventSchema.required).not.toContain("checkpointId");
      expect(eventSchema.required).not.toContain("checkpointSha");
    }
  });

  it("缺省或显式传 null 时线缆帧严格省略三键（满足 C85 零 diff）", () => {
    const rsWire = formatSseFrame("run_started", {
      seq: 1,
      runId: "r_legacy",
      conversationUid: "c_legacy",
      mode: "default"
    });
    const rsParsed = parseSseFrame(rsWire);
    for (const key of PROVENANCE_KEYS) {
      expect(Object.hasOwn(rsParsed.payload, key)).toBe(false);
    }

    const doneNullWire = formatSseFrame("done", {
      seq: 2,
      finishReason: "stop",
      usage: {},
      runtimeKey: null,
      checkpointId: null,
      checkpointSha: null
    });
    const doneParsed = parseSseFrame(doneNullWire);
    for (const key of PROVENANCE_KEYS) {
      expect(doneNullWire).not.toContain(`"${key}"`);
      expect(Object.hasOwn(doneParsed.payload, key)).toBe(false);
    }
  });

  it("传入三字段时在事件与类型结构上完整往返，并拒绝 snake_case 与非字符串", () => {
    const rk = "bigdata-data";
    const cid = "ckpt_20261229_001";
    const csha = "b".repeat(64);

    const rsFrame = buildSseFrame(1, "run_started", {
      runId: "r_p1",
      conversationUid: "c_p1",
      mode: "default",
      runtimeKey: rk,
      checkpointId: cid,
      checkpointSha: csha
    });
    const rsWire = formatSseFrame("run_started", rsFrame.payload);
    const rsRound = parseSseFrame(rsWire);
    expect(rsRound).toEqual(rsFrame);

    const doneFrame = buildSseFrame(2, "done", {
      finishReason: "stop",
      usage: {},
      runtimeKey: rk,
      checkpointId: cid,
      checkpointSha: csha
    });
    const doneWire = formatSseFrame("done", doneFrame.payload);
    const doneRound = parseSseFrame(doneWire);
    expect(doneRound).toEqual(doneFrame);

    // 验证 TypeScript 公开类型兼容三字段
    const tel: DecisionTelemetry = {
      system1Ready: true,
      guardSource: "rule",
      guardLatencyMs: 1,
      routedPacks: [],
      compactedLayers: [],
      breakerTrippedScopes: [],
      runtimeKey: rk,
      checkpointId: cid,
      checkpointSha: csha
    };
    const snap: TurnSnapshot = {
      runId: "r_p1",
      conversationUid: "c_p1",
      mode: "default",
      status: "completed",
      thinkingText: "",
      thinkingElapsedMs: 0,
      content: "",
      cleanContent: "",
      steps: [],
      charts: [],
      customArtifacts: [],
      evidenceTables: [],
      citations: [],
      evidenceMeta: {},
      tasks: [],
      usage: {},
      runtimeKey: rk,
      checkpointId: cid,
      checkpointSha: csha
    };
    const audit: TurnAuditRecord = {
      runId: "r_p1",
      conversationUid: "c_p1",
      userId: "u1",
      mode: "default",
      status: "succeeded",
      totalSteps: 0,
      toolCallCount: 0,
      subagentCount: 0,
      latencyMs: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      cachedTokens: 0,
      system1Ready: true,
      guardLatencyMs: 0,
      compactedLayers: [],
      trippedScopes: [],
      telemetry: {},
      runtimeKey: rk,
      checkpointId: cid,
      checkpointSha: csha
    };
    expect(tel.checkpointId).toBe(cid);
    expect(snap.checkpointSha).toBe(csha);
    expect(audit.runtimeKey).toBe(rk);

    // 验证 AsyncTaskRecord 类型兼容与 mergeTaskRecord 缺省省略、补空、防覆写与终态冻结
    const taskRecord: AsyncTaskRecord = {
      taskUid: "tsk_p1",
      taskType: "deep_report",
      title: "溯源报告",
      status: "queued",
      progressPct: 0,
      runtimeKey: rk,
      checkpointId: cid,
      checkpointSha: csha
    };
    expect(taskRecord.runtimeKey).toBe(rk);
    expect(taskRecord.checkpointId).toBe(cid);
    expect(taskRecord.checkpointSha).toBe(csha);

    const legacyTask = mergeTaskRecord(null, {
      taskUid: "tsk_legacy",
      taskType: "deep_report",
      title: "存量报告",
      status: "queued",
      runtimeKey: null,
      checkpointId: null,
      checkpointSha: null
    });
    for (const key of PROVENANCE_KEYS) {
      expect(Object.hasOwn(legacyTask, key)).toBe(false);
    }

    const pinnedTask = mergeTaskRecord(legacyTask, {
      taskUid: "tsk_legacy",
      status: "running",
      runtimeKey: rk,
      checkpointId: cid
    });
    expect(pinnedTask.runtimeKey).toBe(rk);
    expect(pinnedTask.checkpointId).toBe(cid);
    expect(Object.hasOwn(pinnedTask, "checkpointSha")).toBe(false);

    const completedTask = mergeTaskRecord(pinnedTask, {
      taskUid: "tsk_legacy",
      status: "succeeded",
      runtimeKey: "rt_evil",
      checkpointId: "ckpt_evil",
      checkpointSha: csha
    });
    expect(completedTask.runtimeKey).toBe(rk);
    expect(completedTask.checkpointId).toBe(cid);
    expect(completedTask.checkpointSha).toBe(csha);

    const lateTask = mergeTaskRecord(completedTask, {
      taskUid: "tsk_legacy",
      status: "running",
      runtimeKey: "rt_late",
      checkpointId: "ckpt_late",
      checkpointSha: "c".repeat(64)
    });
    expect(lateTask.status).toBe("succeeded");
    expect(lateTask.runtimeKey).toBe(rk);
    expect(lateTask.checkpointId).toBe(cid);
    expect(lateTask.checkpointSha).toBe(csha);

    // 线缆拦截 snake_case
    for (const badKey of ["runtime_key", "checkpoint_id", "checkpoint_sha"] as const) {
      expect(() =>
        formatSseFrame("run_started", {
          seq: 1,
          runId: "r1",
          conversationUid: "c1",
          mode: "default",
          [badKey]: "v"
        })
      ).toThrow(ProtocolValidationError);
      expect(() =>
        formatSseFrame("done", {
          seq: 2,
          finishReason: "stop",
          usage: {},
          [badKey]: "v"
        })
      ).toThrow(ProtocolValidationError);
    }

    // 线缆拦截非字符串类型
    for (const badVal of [123, true, ["x"], { a: 1 }]) {
      expect(() =>
        formatSseFrame("run_started", {
          seq: 1,
          runId: "r1",
          conversationUid: "c1",
          mode: "default",
          checkpointId: badVal
        })
      ).toThrow(ProtocolValidationError);
    }
  });

  it("属性测试：任意可选三字段组合往返无损且 null/undefined 必省略键", () => {
    const optStr = fc.option(fc.string({ maxLength: 64 }), { nil: undefined });
    const optNullableStr = fc.oneof(fc.constant(null), optStr);
    fc.assert(
      fc.property(optNullableStr, optNullableStr, optNullableStr, (rk, cid, csha) => {
        const rsPayload = {
          seq: 1,
          runId: "r_fc",
          conversationUid: "c_fc",
          mode: "default",
          ...(rk !== undefined ? { runtimeKey: rk } : {}),
          ...(cid !== undefined ? { checkpointId: cid } : {}),
          ...(csha !== undefined ? { checkpointSha: csha } : {})
        };
        const rsWire = formatSseFrame("run_started", rsPayload);
        const rsParsed = parseSseFrame(rsWire);
        for (const [k, v] of [
          ["runtimeKey", rk],
          ["checkpointId", cid],
          ["checkpointSha", csha]
        ] as const) {
          if (v === undefined || v === null) {
            expect(Object.hasOwn(rsParsed.payload, k)).toBe(false);
          } else {
            expect((rsParsed.payload as Record<string, unknown>)[k]).toBe(v);
          }
        }
        const { seq: rsSeq, ...rsRest } = rsParsed.payload;
        expect(buildSseFrame(rsSeq, "run_started", rsRest)).toEqual(rsParsed);

        const donePayload = {
          seq: 2,
          finishReason: "stop" as const,
          usage: {},
          ...(rk !== undefined ? { runtimeKey: rk } : {}),
          ...(cid !== undefined ? { checkpointId: cid } : {}),
          ...(csha !== undefined ? { checkpointSha: csha } : {})
        };
        const doneWire = formatSseFrame("done", donePayload);
        const doneParsed = parseSseFrame(doneWire);
        for (const [k, v] of [
          ["runtimeKey", rk],
          ["checkpointId", cid],
          ["checkpointSha", csha]
        ] as const) {
          if (v === undefined || v === null) {
            expect(Object.hasOwn(doneParsed.payload, k)).toBe(false);
          } else {
            expect((doneParsed.payload as Record<string, unknown>)[k]).toBe(v);
          }
        }
      }),
      { numRuns: 80 }
    );
  });
});
