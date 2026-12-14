import { describe, expect, it } from "vitest";
import {
  formatSseFrame,
  isAllowedTransition,
  isTurnPhase,
  mergeTaskRecord,
  normalizeGuardSource,
  normalizeTaskStatus,
  parseSseFrame,
  validateTransition
} from "../src/index.js";

describe("M06 beta.4 protocol hardening", () => {
  it("支持 TaskStatus expired 与终态单调保护（含 interrupted），拒绝 0.x pending 别名", () => {
    expect(normalizeTaskStatus("expired")).toBe("expired");
    expect(normalizeTaskStatus(" QUEUED ")).toBe("queued");
    expect(() => normalizeTaskStatus("pending")).toThrow();
    expect(() => normalizeTaskStatus("unknown_status")).toThrow();
    const expiredTask = {
      taskUid: "t_exp",
      taskType: "excel",
      title: "过期导出",
      status: "expired" as const,
      progressPct: 10
    };
    expect(mergeTaskRecord(expiredTask, { taskUid: "t_exp", status: "running", progressPct: 80 }).status).toBe("expired");

    const doneTask = {
      taskUid: "t1",
      taskType: "excel",
      title: "导出",
      status: "succeeded" as const,
      progressPct: 100
    };
    const conflict = mergeTaskRecord(doneTask, { taskUid: "t1", status: "cancelled", stage: "取消" });
    expect(conflict.status).toBe("succeeded");

    const interrupted = {
      taskUid: "t2",
      taskType: "report",
      title: "报告",
      status: "interrupted" as const,
      progressPct: 30
    };
    const lateRunning = mergeTaskRecord(interrupted, { taskUid: "t2", status: "running", progressPct: 60 });
    expect(lateRunning.status).toBe("interrupted");
    expect(lateRunning.progressPct).toBe(30);

    // 覆盖 task 创建/更新完整字段合并路径
    const created = mergeTaskRecord(undefined, {
      taskUid: "t3",
      taskType: "excel",
      title: "初始",
      status: "queued",
      progressPct: 0
    });
    const progressed = mergeTaskRecord(created, {
      taskUid: "t3",
      status: "running",
      stage: "query",
      progressPct: 55,
      message: "执行中",
      errorMessage: null
    });
    expect(progressed.status).toBe("running");
    expect(progressed.progressPct).toBe(55);
  });

  it("覆盖 phases.ts 合法与非法跃迁校验以及 formatSseFrame/parseSseFrame 边界", () => {
    expect(isTurnPhase("parked_hitl")).toBe(true);
    expect(isTurnPhase("not_a_phase")).toBe(false);
    expect(isAllowedTransition("finalize", "parked_hitl")).toBe(true);
    expect(isAllowedTransition("done", "call_llm")).toBe(false);
    expect(isAllowedTransition("invalid_from", "done")).toBe(false);
    expect(() => validateTransition("finalize", "done")).not.toThrow();
    expect(() => validateTransition("done", "call_llm")).toThrow();
    expect(() => validateTransition("bad_phase", "done")).toThrow();

    const formatted = formatSseFrame("hitl_request", {
      seq: 9,
      requestId: "r9",
      kind: "form",
      prompt: "确认",
      allowCustomInput: true,
      customInputLabel: "备注",
      customInputPlaceholder: "输入",
      options: []
    });
    const parsed = parseSseFrame(formatted);
    expect(parsed.event).toBe("hitl_request");
    expect((parsed.payload as { customInputLabel?: string }).customInputLabel).toBe("备注");

    // 验证非法 allowCustomInput / 非法 customInputLabel 被拦截
    expect(() =>
      parseSseFrame(
        'id: 10\nevent: hitl_request\ndata: {"seq":10,"requestId":"r10","kind":"form","prompt":"p","allowCustomInput":"yes"}\n\n'
      )
    ).toThrow();
    expect(() =>
      parseSseFrame(
        'id: 11\nevent: hitl_request\ndata: {"seq":11,"requestId":"r11","kind":"form","prompt":"p","customInputLabel":123}\n\n'
      )
    ).toThrow();
  });

  it("normalizeGuardSource 严格收口 4 个标准枚举，拒绝 0.x 旧别名", () => {
    expect(normalizeGuardSource(" RULE ")).toBe("rule");
    expect(normalizeGuardSource("decision_model")).toBe("decision_model");
    expect(normalizeGuardSource("llm_fallback")).toBe("llm_fallback");
    expect(normalizeGuardSource("fail_open")).toBe("fail_open");
    expect(normalizeGuardSource("rule_fast_allow")).toBeNull();
    expect(normalizeGuardSource("fast_path")).toBeNull();
    expect(normalizeGuardSource("d3")).toBeNull();
    expect(normalizeGuardSource("llm")).toBeNull();
    expect(normalizeGuardSource("unknown_src")).toBeNull();
    expect(normalizeGuardSource("")).toBeNull();
    expect(normalizeGuardSource(null)).toBeNull();
  });

  it("hitl_request 默认开启 allowCustomInput 且严格使用 camelCase，支持 subagent_step warn 状态", () => {
    const f1 = parseSseFrame(
      'id: 1\nevent: hitl_request\ndata: {"seq":1,"requestId":"r1","kind":"disambiguation","prompt":"请选择","options":[]}\n\n'
    );
    expect((f1.payload as { allowCustomInput?: boolean }).allowCustomInput).toBe(true);

    const f2 = parseSseFrame(
      'id: 2\nevent: subagent_step\ndata: {"seq":2,"parentStepId":"p1","subagentId":"s1","subagentTitle":"子任务","stepId":"ss1","status":"warn","title":"提示"}\n\n'
    );
    expect((f2.payload as { status: string }).status).toBe("warn");

    const f3 = parseSseFrame(
      'id: 3\nevent: hitl_request\ndata: {"seq":3,"requestId":"r3","kind":"form","prompt":"p","fields":[{"name":"c","label":"列","fieldType":"multiselect","allowCustom":true}]}\n\n'
    );
    const fields = (f3.payload as { fields?: Array<{ fieldType?: string; allowCustom?: boolean }> }).fields;
    expect(fields?.[0]?.fieldType).toBe("multiselect");
    expect(fields?.[0]?.allowCustom).toBe(true);
  });
});
