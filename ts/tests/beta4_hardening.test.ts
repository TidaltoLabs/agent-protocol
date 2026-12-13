import { describe, expect, it } from "vitest";
import { mergeTaskRecord, normalizeGuardSource, normalizeTaskStatus, parseSseFrame } from "../src/index.js";

describe("M06 beta.4 protocol hardening", () => {
  it("支持 TaskStatus expired 与终态单调保护（含 interrupted）", () => {
    expect(normalizeTaskStatus("expired")).toBe("expired");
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
  });

  it("normalizeGuardSource 归一化历史与内部别名", () => {
    expect(normalizeGuardSource("rule_fast_allow")).toBe("rule");
    expect(normalizeGuardSource("fast_path")).toBe("rule");
    expect(normalizeGuardSource("d3")).toBe("decision_model");
    expect(normalizeGuardSource("llm")).toBe("llm_fallback");
    expect(normalizeGuardSource("unknown_src")).toBeNull();
  });

  it("hitl_request 默认开启 allowCustomInput 且支持 subagent_step warn 状态", () => {
    const f1 = parseSseFrame(
      'id: 1\nevent: hitl_request\ndata: {"seq":1,"requestId":"r1","kind":"disambiguation","prompt":"请选择","options":[]}\n\n'
    );
    expect((f1.payload as { allowCustomInput?: boolean }).allowCustomInput).toBe(true);

    const f2 = parseSseFrame(
      'id: 2\nevent: subagent_step\ndata: {"seq":2,"parentStepId":"p1","subagentId":"s1","subagentTitle":"子任务","stepId":"ss1","status":"warn","title":"提示"}\n\n'
    );
    expect((f2.payload as { status: string }).status).toBe("warn");

    const f3 = parseSseFrame(
      'id: 3\nevent: hitl_request\ndata: {"seq":3,"requestId":"r3","kind":"form","prompt":"p","fields":[{"name":"c","label":"列","field_type":"multiselect","allow_custom":true}]}\n\n'
    );
    const fields = (f3.payload as { fields?: Array<{ fieldType?: string; allowCustom?: boolean }> }).fields;
    expect(fields?.[0]?.fieldType).toBe("multiselect");
    expect(fields?.[0]?.allowCustom).toBe(true);
  });
});
