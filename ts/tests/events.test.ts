import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_EVENTS,
  ProtocolValidationError,
  formatSseFrame,
  mergeTaskRecord,
  normalizeTaskStatus,
  parseSseFrame,
  type CustomArtifactPayload,
  type DonePayload,
  type EvidenceTablePayload,
  type HitlRequestEventPayload,
  type StepStartPayload,
  type SubagentStepPayload,
  type TransitionRecord,
  type TurnSnapshot
} from "../src/index.js";

describe("SSE v1 帧解析与序列化", () => {
  it("应正确序列化与解析全部 18 种合法事件", () => {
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
      [
        "custom_artifact",
        {
          seq: 11,
          artifactId: "art_canvas_1",
          artifactType: "canvas",
          title: "交互画布",
          mode: "replace",
          data: { blocks: [{ kind: "kpi", val: 99 }] },
          schemaVersion: "1.0"
        }
      ],
      ["evidence_table", { seq: 12, tableId: "t1", title: "表", columns: ["A"], rows: [{ A: 1 }], totalRows: 1 }],
      ["evidence_meta", { seq: 13, citations: [{ label: "体检空间" }], sqlTrace: { datasource: "starrocks" } }],
      ["hitl_request", { seq: 14, requestId: "h1", kind: "approval", prompt: "确认？", options: [] }],
      ["async_task_created", { seq: 15, taskUid: "tsk_1", taskType: "deep_report", title: "报告", status: "queued" }],
      ["async_task_updated", { seq: 16, taskUid: "tsk_1", status: "running", progressPct: 50 }],
      ["done", { seq: 17, finishReason: "stop", usage: {}, totalMs: 800, totalSteps: 2 }],
      ["error", { seq: 18, errorCode: "TIMEOUT", message: "超时", retryable: true }]
    ];

    expect(ALLOWED_EVENTS).toHaveLength(18);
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

  it("0.3.0 扁平化与 17 类事件对称强校验应生效", () => {
    // 1. spaceCode 兼容归一到 scopeCode，disambiguation + candidates 自动升格，pending -> queued
    const tbl = parseSseFrame(
      formatSseFrame("evidence_table", {
        seq: 1,
        tableId: "t1",
        title: "明细",
        columns: ["a"],
        rows: [[1]],
        totalRows: 1,
        spaceCode: "org.exam",
        spaceName: "体检域"
      })
    );
    const tblPayload = tbl.payload as EvidenceTablePayload;
    expect(tblPayload.scopeCode).toBe("org.exam");
    expect(tblPayload.scopeName).toBe("体检域");

    const hitl = parseSseFrame(
      'id: 2\nevent: hitl_request\ndata: {"seq":2,"requestId":"h2","kind":"disambiguation","prompt":"选哪一个","metadata":{"entityType":"person","candidates":[{"id":"p1","name":"张三"}]}}\n\n'
    );
    const hitlPayload = hitl.payload as HitlRequestEventPayload;
    expect(hitlPayload.kind).toBe("disambiguation");
    expect(hitlPayload.entityType).toBe("person");
    expect(hitlPayload.options[0]?.label).toBe("张三");

    const done = parseSseFrame(
      formatSseFrame("done", {
        seq: 3,
        finishReason: "circuit_breaker",
        reasonDetail: "连续失败两次",
        usage: {}
      })
    );
    expect((done.payload as DonePayload).reasonDetail).toBe("连续失败两次");

    // 2. task 归一化与终态防回退
    expect(normalizeTaskStatus("pending")).toBe("queued");
    const t1 = mergeTaskRecord(null, { taskUid: "t_1", taskType: "excel_export", title: "导出", status: "pending" });
    expect(t1.status).toBe("queued");
    const t2 = mergeTaskRecord(t1, { taskUid: "t_1", status: "succeeded" });
    expect(t2.progressPct).toBe(100);
    const t3 = mergeTaskRecord(t2, { taskUid: "t_1", status: "running", progressPct: 20 });
    expect(t3.status).toBe("succeeded");

    // 3. 17 类事件必填字段缺失对称校验
    expect(() =>
      parseSseFrame('event: run_started\ndata: {"seq":1,"runId":"r1"}\n\n')
    ).toThrow(ProtocolValidationError);
    expect(() =>
      parseSseFrame('event: step_end\ndata: {"seq":2,"stepId":"s1","status":"invalid_st","latencyMs":10}\n\n')
    ).toThrow(ProtocolValidationError);
    expect(() =>
      parseSseFrame('event: evidence_table\ndata: {"seq":3,"tableId":"t1","title":"x","columns":[],"rows":"bad","totalRows":0}\n\n')
    ).toThrow(ProtocolValidationError);
    expect(() =>
      parseSseFrame('event: done\ndata: {"seq":4,"finishReason":"bogus","usage":{}}\n\n')
    ).toThrow(ProtocolValidationError);

    // 4. 0.4.0 custom_artifact 与 hitl form/multiSelect 校验
    const customEv = parseSseFrame(
      formatSseFrame("custom_artifact", {
        seq: 5,
        artifactId: "doc_1",
        artifactType: "canvas",
        title: "文档画布",
        mode: "merge",
        data: { title: "新标题" }
      } as CustomArtifactPayload)
    );
    expect((customEv.payload as CustomArtifactPayload).mode).toBe("merge");

    expect(() =>
      parseSseFrame('event: custom_artifact\ndata: {"seq":6,"artifactId":"d","artifactType":"canvas","mode":"bad"}\n\n')
    ).toThrow(ProtocolValidationError);

    const formHitl = parseSseFrame(
      formatSseFrame("hitl_request", {
        seq: 7,
        requestId: "req_f",
        kind: "form",
        prompt: "填写参数",
        options: [],
        multiSelect: true,
        fields: [{ name: "scope", label: "范围", fieldType: "select", required: true }],
        initialValues: { scope: "all" }
      } as HitlRequestEventPayload)
    );
    expect((formHitl.payload as HitlRequestEventPayload).multiSelect).toBe(true);
    expect((formHitl.payload as HitlRequestEventPayload).fields).toHaveLength(1);
  });

  it("0.5.0 step_start 应支持 hidden 与 isMeta/is_meta 契约校验", () => {
    const sse = formatSseFrame("step_start", {
      seq: 1,
      stepId: "s_meta",
      toolName: "expand_tool_access",
      title: "扩展工具集",
      hidden: true,
      isMeta: true
    } as StepStartPayload);
    const parsed = parseSseFrame(sse);
    const payload = parsed.payload as StepStartPayload;
    expect(payload.hidden).toBe(true);
    expect(payload.isMeta).toBe(true);

    const snakeParsed = parseSseFrame(
      'event: step_start\ndata: {"seq": 2, "stepId": "s_meta_2", "toolName": "search_tools", "title": "检索工具", "hidden": true, "is_meta": true}\n\n'
    );
    expect((snakeParsed.payload as StepStartPayload).isMeta).toBe(true);

    expect(() =>
      parseSseFrame('event: step_start\ndata: {"seq": 3, "stepId": "s3", "toolName": "t", "title": "x", "hidden": "yes"}\n\n')
    ).toThrow(ProtocolValidationError);
  });

  it("0.5.1 subagent_step 应支持可选 toolName/latencyMs/ok/errorCode/argsSummary 契约校验", () => {
    const sse = formatSseFrame("subagent_step", {
      seq: 10,
      parentStepId: "s_parent",
      subagentId: "sub_1",
      subagentTitle: "数据下钻",
      stepId: "ss_1",
      status: "ok",
      title: "执行检索",
      toolName: "ws_run_sql",
      latencyMs: 42,
      ok: true,
      errorCode: "",
      argsSummary: { limit: 5 }
    } as SubagentStepPayload);
    const parsed = parseSseFrame(sse);
    const payload = parsed.payload as SubagentStepPayload;
    expect(payload.toolName).toBe("ws_run_sql");
    expect(payload.latencyMs).toBe(42);
    expect(payload.ok).toBe(true);
    expect(payload.argsSummary).toEqual({ limit: 5 });

    expect(() =>
      parseSseFrame(
        'event: subagent_step\ndata: {"seq": 11, "parentStepId": "s1", "subagentId": "sub1", "subagentTitle": "子任务", "stepId": "ss2", "status": "ok", "title": "t", "latencyMs": -1}\n\n'
      )
    ).toThrow(ProtocolValidationError);
  });

  it("1.0.0-beta.1 TurnSnapshot 应支持可选 phase 与 transitions 跃迁记录", () => {
    const rec: TransitionRecord = {
      fromPhase: "route",
      toPhase: "reconcile",
      step: 1,
      reason: "initial_route",
      timestampMs: 100
    };
    const snap: TurnSnapshot = {
      runId: "r_1",
      conversationUid: "c_1",
      mode: "default",
      status: "completed",
      thinkingText: "",
      thinkingElapsedMs: 0,
      content: "ok",
      cleanContent: "ok",
      steps: [],
      charts: [],
      customArtifacts: [],
      evidenceTables: [],
      citations: [],
      evidenceMeta: {},
      tasks: [],
      usage: {},
      phase: "done",
      transitions: [rec]
    };
    expect(snap.phase).toBe("done");
    expect(snap.transitions?.[0]?.toPhase).toBe("reconcile");
  });
});
