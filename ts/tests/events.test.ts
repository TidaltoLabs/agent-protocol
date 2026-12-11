import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_EVENTS,
  ProtocolValidationError,
  formatSseFrame,
  parseSseFrame
} from "../src/index.js";

describe("SSE v1 帧解析与序列化", () => {
  it("应正确序列化与解析全部 17 种合法事件", () => {
    const samples: Array<[typeof ALLOWED_EVENTS[number], Record<string, unknown>]> = [
      ["run_started", { seq: 1, runId: "r1", conversationUid: "c1", mode: "default" }],
      ["thinking_delta", { seq: 2, delta: "思考中", elapsedMs: 120, done: false }],
      ["content_delta", { seq: 3, delta: "正文" }],
      ["content_reset", { seq: 4, reason: "exit_gate_rewrite" }],
      ["context_compacted", { seq: 5, beforeTokens: 9000, afterTokens: 3200, keptMessages: 8 }],
      ["step_start", { seq: 6, stepId: "s1", toolName: "search", title: "检索", stepIndex: 1, phase: "discover" }],
      [
        "step_retry",
        {
          seq: 7,
          stepId: "s1",
          attempt: 1,
          maxAttempts: 3,
          reasonCode: "SQL_GUARD",
          reasonText: "补充限定",
          fixHint: "LIMIT"
        }
      ],
      ["step_end", { seq: 8, stepId: "s1", status: "ok", latencyMs: 12, ok: true, masked: false }],
      ["subagent_step", { seq: 9, parentStepId: "s2", subagentId: "sub1", subagentTitle: "子任务", stepId: "ss1", status: "ok", title: "步骤" }],
      ["chart", { seq: 10, chartId: "ch_1", chartType: "bar", title: "柱图", option: {} }],
      ["evidence_table", { seq: 11, tableId: "t1", title: "表", columns: ["A"], rows: [{ A: 1 }], totalRows: 1 }],
      ["evidence_meta", { seq: 12, citations: [{ label: "体检空间" }], sqlTrace: { datasource: "starrocks" } }],
      ["hitl_request", { seq: 13, requestId: "h1", kind: "approval", prompt: "确认？", options: [] }],
      ["async_task_created", { seq: 14, taskUid: "tsk_1", taskType: "deep_report", title: "报告", status: "queued" }],
      ["async_task_updated", { seq: 15, taskUid: "tsk_1", status: "running", progressPct: 50 }],
      ["done", { seq: 16, finishReason: "stop", usage: {}, totalMs: 800, totalSteps: 2 }],
      ["error", { seq: 17, errorCode: "TIMEOUT", message: "超时", retryable: true }]
    ];

    expect(ALLOWED_EVENTS).toHaveLength(17);
    expect(samples).toHaveLength(ALLOWED_EVENTS.length);
    for (const [ev, payload] of samples) {
      const raw = formatSseFrame(ev, payload as { seq: number });
      const parsed = parseSseFrame(raw);
      expect(parsed.event).toBe(ev);
      expect(parsed.seq).toBe(payload.seq);
    }
  });

  it("应对非法事件名、缺失 seq 和无效 JSON 抛出同源错误码", () => {
    expect(() => parseSseFrame('event: unknown\ndata: {"seq": 1}\n\n')).toThrow(ProtocolValidationError);
    try {
      parseSseFrame('event: unknown\ndata: {"seq": 1}\n\n');
    } catch (err) {
      expect((err as ProtocolValidationError).errorCode).toBe("UNKNOWN_EVENT_TYPE");
    }

    try {
      parseSseFrame('event: content_delta\ndata: {"delta": "x"}\n\n');
    } catch (err) {
      expect((err as ProtocolValidationError).errorCode).toBe("MISSING_SEQ");
    }

    try {
      parseSseFrame("event: content_delta\ndata: {bad\n\n");
    } catch (err) {
      expect((err as ProtocolValidationError).errorCode).toBe("INVALID_JSON_PAYLOAD");
    }

    try {
      parseSseFrame("");
    } catch (err) {
      expect((err as ProtocolValidationError).errorCode).toBe("INVALID_JSON_PAYLOAD");
    }
  });

  it("当存在总仓黄金夹具时应全量通过", () => {
    const fixturePath = path.resolve(process.cwd(), "../../../fixtures/protocol-v1/sse-events.json");
    if (!existsSync(fixturePath)) return;
    const data = JSON.parse(readFileSync(fixturePath, "utf8")) as {
      cases: Array<{
        id: string;
        expectValid: boolean;
        frame: string;
        expectedEvent?: string;
        expectedSeq?: number;
        expectedError?: string;
      }>;
    };
    for (const c of data.cases) {
      if (c.expectValid) {
        const res = parseSseFrame(c.frame);
        expect(res.event).toBe(c.expectedEvent);
        expect(res.seq).toBe(c.expectedSeq);
      } else {
        try {
          parseSseFrame(c.frame);
          throw new Error(`预期拒绝但通过: ${c.id}`);
        } catch (err) {
          expect(err).toBeInstanceOf(ProtocolValidationError);
          expect((err as ProtocolValidationError).errorCode).toBe(c.expectedError);
        }
      }
    }
  });
});
