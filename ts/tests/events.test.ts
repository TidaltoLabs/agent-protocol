import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_EVENTS,
  ALLOWED_TRANSITIONS,
  InvalidTransitionError,
  ProtocolValidationError,
  TERMINAL_TURN_PHASES,
  TURN_PHASES,
  buildSseFrame,
  formatSseFrame,
  isAllowedTransition,
  isTurnPhase,
  mergeTaskRecord,
  normalizeTaskStatus,
  parseSseFrame,
  validateTransition,
  type CustomArtifactPayload,
  type DonePayload,
  type EvidenceMetaPayload,
  type EvidenceTablePayload,
  type HitlRequestEventPayload,
  type PhaseChangedPayload,
  type StepStartPayload,
  type SubagentStepPayload,
  type TransitionRecord,
  type TurnSnapshot
} from "../src/index.js";

describe("SSE v1 帧解析与序列化", () => {
  it("应正确序列化与解析全部 19 种合法事件", () => {
    const samples: Array<[typeof ALLOWED_EVENTS[number], Record<string, unknown>]> = [
      ["run_started", { seq: 1, runId: "r1", conversationUid: "c1", mode: "default" }],
      ["thinking_delta", { seq: 2, delta: "思考中", elapsedMs: 120, done: false }],
      ["content_delta", { seq: 3, delta: "正文" }],
      ["content_reset", { seq: 4, reason: "exit_gate_rewrite" }],
      ["context_compacted", { seq: 5, beforeTokens: 9000, afterTokens: 3200, keptMessages: 8 }],
      ["step_start", { seq: 6, stepId: "s1", toolName: "search", title: "检索", stepIndex: 1, phase: "discover", category: "meta" }],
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
      ["step_end", { seq: 8, stepId: "s1", status: "ok", latencyMs: 12, ok: true, masked: false, resultSummary: { count: 2 } }],
      [
        "subagent_step",
        {
          seq: 9,
          parentStepId: "s2",
          subagentId: "sub1",
          subagentTitle: "子任务",
          stepId: "ss1",
          status: "ok",
          title: "步骤",
          stepIndex: 1,
          phase: "execute_query",
          category: "data_query",
          resultSummary: { rows: 5 }
        }
      ],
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
      ["evidence_meta", { seq: 13, citations: [{ label: "体检空间" }], metadata: { sqlTrace: { datasource: "starrocks" } } }],
      ["hitl_request", { seq: 14, requestId: "h1", kind: "approval", prompt: "确认？", options: [] }],
      ["async_task_created", { seq: 15, taskUid: "tsk_1", taskType: "deep_report", title: "报告", status: "queued" }],
      ["async_task_updated", { seq: 16, taskUid: "tsk_1", status: "running", progressPct: 50 }],
      ["phase_changed", { seq: 19, fromPhase: "ingress", toPhase: "route", step: 0, reason: "turn_routing" }],
      ["done", { seq: 17, finishReason: "stop", usage: {}, totalMs: 800, totalSteps: 2 }],
      ["error", { seq: 18, errorCode: "TIMEOUT", message: "超时", retryable: true }]
    ];

    expect(ALLOWED_EVENTS).toHaveLength(19);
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

  it("subagent_step 应拒收布尔 stepIndex、负数 stepIndex 与非对象 resultSummary", () => {
    const base = {
      seq: 10,
      parentStepId: "s1",
      subagentId: "sub1",
      subagentTitle: "子调研",
      stepId: "ss1",
      status: "ok",
      title: "完成"
    };
    expect(() =>
      parseSseFrame(formatSseFrame("subagent_step", { ...base, stepIndex: true } as unknown as { seq: number }))
    ).toThrow(ProtocolValidationError);
    expect(() =>
      parseSseFrame(formatSseFrame("subagent_step", { ...base, stepIndex: -1 } as unknown as { seq: number }))
    ).toThrow(ProtocolValidationError);
    expect(() =>
      parseSseFrame(formatSseFrame("subagent_step", { ...base, resultSummary: [] } as unknown as { seq: number }))
    ).toThrow(ProtocolValidationError);
  });

  it("1.0 扁平化与 17 类事件对称强校验应生效（严格 camelCase，不兼容 spaceCode/candidates/pending）", () => {
    const tbl = parseSseFrame(
      formatSseFrame("evidence_table", {
        seq: 1,
        tableId: "t1",
        title: "明细",
        columns: ["a"],
        rows: [[1]],
        totalRows: 1,
        metadata: { scopeCode: "org.exam", scopeName: "体检域" }
      })
    );
    const tblPayload = tbl.payload as EvidenceTablePayload;
    expect(tblPayload.metadata?.scopeCode).toBe("org.exam");
    expect(tblPayload.metadata?.scopeName).toBe("体检域");

    const hitl = parseSseFrame(
      'id: 2\nevent: hitl_request\ndata: {"seq":2,"requestId":"h2","kind":"disambiguation","entityType":"person","prompt":"选哪一个","options":[{"id":"p1","label":"张三"}]}\n\n'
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
    expect(normalizeTaskStatus("queued")).toBe("queued");
    expect(() => normalizeTaskStatus("pending")).toThrow();
    const t1 = mergeTaskRecord(null, { taskUid: "t_1", taskType: "excel_export", title: "导出", status: "queued" });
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

  it("1.0 step_start 应严格支持 hidden 与 camelCase isMeta 契约校验", () => {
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

  it("1.0.0-beta.2 应支持 phase_changed、12 态跃迁矩阵与严格 error.retryable / mergeTaskRecord", () => {
    expect(TURN_PHASES).toHaveLength(12);
    expect(TURN_PHASES).toContain("synthesis");
    expect(isTurnPhase("synthesis")).toBe(true);
    expect(isTurnPhase("nope")).toBe(false);
    expect(isAllowedTransition("act_tools", "synthesis")).toBe(true);
    expect(isAllowedTransition("done", "ingress")).toBe(false);

    for (const term of TERMINAL_TURN_PHASES) {
      expect(ALLOWED_TRANSITIONS[term].size).toBe(0);
      expect(() => validateTransition(term, "reconcile")).toThrow(InvalidTransitionError);
    }

    const sse = formatSseFrame("phase_changed", {
      seq: 30,
      fromPhase: "act_tools",
      toPhase: "synthesis",
      step: 2,
      reason: "circuit_breaker"
    } as PhaseChangedPayload);
    const parsed = parseSseFrame(sse);
    expect(parsed.event).toBe("phase_changed");
    expect((parsed.payload as PhaseChangedPayload).toPhase).toBe("synthesis");

    expect(() =>
      parseSseFrame('event: error\ndata: {"seq": 31, "errorCode": "E", "message": "m", "retryable": "false"}\n\n')
    ).toThrow(ProtocolValidationError);

    const doneTask = mergeTaskRecord(null, {
      taskUid: "tsk_ts_1",
      taskType: "excel",
      title: "导出",
      status: "succeeded",
      stage: "done",
      progressPct: 100
    });
    const afterLate = mergeTaskRecord(doneTask, {
      taskUid: "tsk_ts_1",
      status: "running",
      stage: "late_running",
      progressPct: 10,
      errorMessage: "late"
    });
    expect(afterLate.status).toBe("succeeded");
    expect(afterLate.stage).toBe("done");
    expect(afterLate.errorMessage).toBeNull();

    const runningTask = mergeTaskRecord(null, {
      taskUid: "tsk_ts_2",
      taskType: "excel",
      title: "导出",
      status: "running",
      stage: "s1",
      progressPct: 50
    });
    const afterNullPatch = mergeTaskRecord(runningTask, {
      taskUid: "tsk_ts_2",
      status: "running",
      stage: null,
      progressPct: null
    } as unknown as Parameters<typeof mergeTaskRecord>[1]);
    expect(afterNullPatch.progressPct).toBe(50);
    expect(afterNullPatch.stage).toBe("s1");

    for (const badSse of [
      'event: phase_changed\ndata: {"seq": 32, "fromPhase": "ingress", "toPhase": "route", "step": true}\n\n',
      'event: phase_changed\ndata: {"seq": 33, "fromPhase": "ingress", "toPhase": "route", "reason": 123}\n\n',
      'event: phase_changed\ndata: {"seq": 34, "fromPhase": "ingress", "toPhase": "route", "timestampMs": 1.5}\n\n',
      'event: error\ndata: {"seq": 35, "errorCode": "E", "message": "m", "retryable": null}\n\n',
      'event: step_start\ndata: {"seq": 36, "stepId": "s", "toolName": "t", "title": "t", "isMeta": "false"}\n\n',
      'event: async_task_updated\ndata: {"seq": 37, "taskUid": "t1", "status": "running", "progressPct": 12.5}\n\n',
      'event: context_compacted\ndata: {"seq": 38, "beforeTokens": 100.5, "afterTokens": 50}\n\n',
      'event: context_compacted\ndata: {"seq": 42, "beforeTokens": 100, "afterTokens": 50, "keptMessages": null}\n\n',
      'event: step_end\ndata: {"seq": 39, "stepId": "s1", "status": "ok", "latencyMs": 1.2}\n\n',
      'event: evidence_table\ndata: {"seq": 40, "tableId": "t1", "title": "t", "columns": [], "rows": [], "totalRows": 2.5}\n\n',
      'event: run_started\ndata: {"seq": 43, "runId": "r", "conversationUid": "c", "mode": "m", "resumedFromSeq": 1.5}\n\n',
      'event: step_start\ndata: {"seq": 44, "stepId": "s", "toolName": "t", "title": "t", "stepIndex": "1"}\n\n',
      'event: done\ndata: {"seq": 45, "finishReason": "stop", "usage": {}, "totalMs": "100"}\n\n',
      'event: hitl_request\ndata: {"seq": 46, "requestId": "h", "kind": "approval", "prompt": "p", "multiSelect": "true", "options": []}\n\n',
      'event: hitl_request\ndata: {"seq": 47, "requestId": "h2", "kind": "form", "prompt": "p", "options": [], "fields": [{"name": "a", "label": "b", "required": "true"}]}\n\n',
      'event: hitl_request\ndata: {"seq": 48, "requestId": "h3", "kind": "approval", "prompt": "p", "options": "bad"}\n\n',
      'event: hitl_request\ndata: {"seq": 49, "requestId": "h4", "kind": "approval", "prompt": "p", "options": [{"id": "", "label": "bad"}]}\n\n',
      'event: step_start\ndata: {"seq": 50, "stepId": "", "toolName": "t", "title": "t"}\n\n'
    ]) {
      expect(() => parseSseFrame(badSse)).toThrow(ProtocolValidationError);
    }

    // chart.option 缺失时自动补默认 {}，buildSseFrame 正常构建，formatSseFrame 剥离 null
    const chartFrame = parseSseFrame('event: chart\ndata: {"seq": 51, "chartId": "ch1", "chartType": "mermaid", "title": "流程图"}\n\n');
    expect((chartFrame.payload as { option: Record<string, unknown> }).option).toEqual({});

    const built = buildSseFrame(52, "run_started", { runId: "r1", conversationUid: "c1", mode: "default" });
    expect(built.event).toBe("run_started");
    expect(built.seq).toBe(52);

    const sseNullStripped = formatSseFrame("step_end", {
      seq: 53,
      stepId: "s1",
      status: "ok",
      latencyMs: 10,
      summary: null
    });
    expect(sseNullStripped).not.toContain('"summary":null');

    // mergeTaskRecord 终态冻结 title/summaryPayload/updatedAt 并校验 progressPct 边界
    const doneRec = mergeTaskRecord(null, {
      taskUid: "t_freeze",
      taskType: "report",
      title: "定稿",
      status: "succeeded",
      progressPct: 100,
      summaryPayload: { step: 1 },
      updatedAt: "2026-12-14T10:00:00Z"
    });
    const afterLateTask = mergeTaskRecord(doneRec, {
      taskUid: "t_freeze",
      status: "running",
      title: "迟到改写",
      summaryPayload: { step: 2 },
      updatedAt: "2026-12-14T09:00:00Z"
    });
    expect(afterLateTask.title).toBe("定稿");
    expect(afterLateTask.summaryPayload).toEqual({ step: 1 });
    expect(afterLateTask.updatedAt).toBe("2026-12-14T10:00:00Z");

    expect(() =>
      mergeTaskRecord(null, { taskUid: "t_bad", status: "running", progressPct: 101 })
    ).toThrow(ProtocolValidationError);

    expect(() =>
      formatSseFrame("async_task_updated", {
        seq: 41,
        taskUid: "t1",
        status: "running",
        progressPct: Number.NaN
      } as unknown as Parameters<typeof formatSseFrame>[1])
    ).toThrow(ProtocolValidationError);
  });

  it("EvidenceTablePayload 与 EvidenceMetaPayload 支持可选默认泛型 metadata", () => {
    interface CustomTableMeta extends Record<string, unknown> {
      readonly scopeCode: string;
      readonly exportTicket?: string;
    }
    type CustomCitationMeta = {
      readonly sourceSystem: string;
      readonly latencyMs: number;
    };

    const typedTable: EvidenceTablePayload<CustomTableMeta> = {
      seq: 1,
      tableId: "tbl_generic",
      title: "泛型表",
      columns: ["col1"],
      rows: [["v1"]],
      totalRows: 1,
      metadata: { scopeCode: "org_a", exportTicket: "tk_1" }
    };
    const typedMeta: EvidenceMetaPayload<CustomCitationMeta> = {
      seq: 2,
      citations: [{ id: "c1" }],
      metadata: { sourceSystem: "warehouse", latencyMs: 42 }
    };

    // 向后兼容：无泛型消费与默认 Record<string, unknown> 完全互通
    const untypedTable: EvidenceTablePayload = typedTable;
    const untypedMeta: EvidenceMetaPayload = typedMeta;

    expect(typedTable.metadata?.scopeCode).toBe("org_a");
    expect(typedTable.metadata?.exportTicket).toBe("tk_1");
    expect(typedMeta.metadata?.sourceSystem).toBe("warehouse");
    expect(typedMeta.metadata?.latencyMs).toBe(42);
    expect(formatSseFrame("evidence_table", untypedTable)).toContain('"scopeCode":"org_a"');
    expect(formatSseFrame("evidence_meta", untypedMeta)).toContain('"sourceSystem":"warehouse"');
  });
});
