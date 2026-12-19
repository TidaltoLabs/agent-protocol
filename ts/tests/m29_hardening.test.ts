import { describe, expect, it } from "vitest";
import { normalizeIsoDateTime } from "../src/_datetime.js";
import {
  ProtocolValidationError,
  buildSseFrame,
  formatSseFrame,
  mergeTaskRecord,
  normalizeGuardSource,
  normalizeTaskStatus,
  parseSseFrame,
  stripDanglingArtifactPlaceholders,
  stripDanglingChartPlaceholders
} from "../src/index.js";

describe("M29a TypeScript 端契约加固", () => {
  it("normalizeIsoDateTime 严格执行公历/闰年校验并与 Python 输出字节级对齐", () => {
    expect(normalizeIsoDateTime("2024-02-29T23:59:59Z", "t")).toBe("2024-02-29T23:59:59Z");
    expect(normalizeIsoDateTime("2000-02-29T00:00:00+00:00", "t")).toBe("2000-02-29T00:00:00Z");
    expect(normalizeIsoDateTime("2026-12-19T10:30:00-00:00", "t")).toBe("2026-12-19T10:30:00Z");
    expect(normalizeIsoDateTime("2026-12-19T10:30:00.123000Z", "t")).toBe("2026-12-19T10:30:00.123Z");
    expect(normalizeIsoDateTime("2026-12-19T10:30:00.000000Z", "t")).toBe("2026-12-19T10:30:00Z");
    expect(normalizeIsoDateTime("2026-12-19T10:30:00.123456789Z", "t")).toBe("2026-12-19T10:30:00.123456Z");
    expect(normalizeIsoDateTime("2026-12-19T10:30+0800", "t")).toBe("2026-12-19T10:30:00+08:00");
    expect(normalizeIsoDateTime("2026-12-19", "t")).toBe("2026-12-19T00:00:00");

    for (const bad of [
      1765612800,
      "1765612800",
      "2026-02-30T00:00:00Z",
      "2025-02-29T00:00:00Z",
      "1900-02-29T00:00:00Z",
      "2026-04-31T00:00:00Z",
      "0000-01-01T00:00:00Z",
      "2026-13-01T00:00:00Z",
      "2026-12-19T24:00:00Z",
      "2026-12-19T10:30:00+24:00",
      "2024-02-29T23:59:59Z\n"
    ]) {
      expect(() => normalizeIsoDateTime(bad, "expiresAt")).toThrow(ProtocolValidationError);
    }
  });

  it("WHATWG SSE 解析、非有限数值、循环引用与原型污染防护", () => {
    const raw = '\ufeff:comment\rid: 1\rid: 9\u0000bad\revent: content_delta\rdata: {"seq": 1,\rdata: "delta": "hi"}\r\r';
    expect(parseSseFrame(raw).seq).toBe(1);

    expect(() => parseSseFrame('id: 5\nevent: content_delta\ndata: {"seq": 4, "delta": "x"}\n\n')).toThrow(
      ProtocolValidationError
    );
    try {
      parseSseFrame('id: 4\nevent:  content_delta\ndata: {"seq": 4, "delta": "x"}\n\n');
      throw new Error("应拒绝双空格 event:");
    } catch (err) {
      expect((err as ProtocolValidationError).errorCode).toBe("UNKNOWN_EVENT_TYPE");
    }

    // 1e999 溢出为 Infinity 必须拦截
    expect(() =>
      parseSseFrame('id: 1\nevent: chart\ndata: {"seq":1,"chartId":"c","chartType":"bar","title":"t","option":{"x":1e999}}\n\n')
    ).toThrow(ProtocolValidationError);

    // 循环引用与非法 JS 类型拦截
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() =>
      formatSseFrame("chart", { seq: 1, chartId: "c", chartType: "bar", title: "t", option: cyclic })
    ).toThrow(ProtocolValidationError);
    expect(() =>
      formatSseFrame("chart", { seq: 1, chartId: "c", chartType: "bar", title: "t", option: { bad: [undefined] } })
    ).toThrow(ProtocolValidationError);
    expect(() =>
      formatSseFrame("chart", { seq: 1, chartId: "c", chartType: "bar", title: "t", option: { d: new Date() } })
    ).toThrow(ProtocolValidationError);
    expect(() =>
      formatSseFrame("chart", { seq: 1, chartId: "c", chartType: "bar", title: "t", option: { fn: () => 1 } })
    ).toThrow(ProtocolValidationError);

    // DAG 非循环共享对象必须放行
    const shared = { k: 1 };
    const dagWire = formatSseFrame("chart", {
      seq: 1,
      chartId: "c",
      chartType: "bar",
      title: "t",
      option: { a: shared, b: shared }
    });
    expect(dagWire).toContain('"a":{"k":1}');

    // 原型污染防护
    const parsedProto = parseSseFrame(
      'id: 2\nevent: content_delta\ndata: {"seq": 2, "delta": "safe", "__proto__": {"polluted": true}}\n\n'
    );
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.hasOwn(parsedProto.payload, "__proto__")).toBe(true);

    // HitlOption.metadata: null 必拒；$ref 子模型未知键丢弃；defaultValue null 省略而 0/false/"" 保留
    expect(() =>
      parseSseFrame(
        'id: 3\nevent: hitl_request\ndata: {"seq":3,"requestId":"h","kind":"approval","prompt":"p","options":[{"id":"1","label":"a","metadata":null}]}\n\n'
      )
    ).toThrow(ProtocolValidationError);

    const hitl = parseSseFrame(
      'id: 4\nevent: hitl_request\ndata: {"seq":4,"requestId":"h","kind":"form","prompt":"p","options":[{"id":"1","label":"a","extraOpt":9}],"fields":[{"name":"n1","label":"l1","defaultValue":null},{"name":"n2","label":"l2","defaultValue":0},{"name":"n3","label":"l3","defaultValue":false},{"name":"n4","label":"l4","defaultValue":""}]}\n\n'
    );
    const hitlPayload = hitl.payload as {
      options: Array<Record<string, unknown>>;
      fields: Array<Record<string, unknown>>;
    };
    expect(hitlPayload.options[0]?.extraOpt).toBeUndefined();
    expect(hitlPayload.options[0]?.metadata).toEqual({});
    expect(Object.hasOwn(hitlPayload.fields[0] ?? {}, "defaultValue")).toBe(false);
    expect(hitlPayload.fields[1]?.defaultValue).toBe(0);
    expect(hitlPayload.fields[2]?.defaultValue).toBe(false);
    expect(hitlPayload.fields[3]?.defaultValue).toBe("");

    // buildSseFrame 拒收过期 finishReason "length"
    expect(() => buildSseFrame(1, "done", { finishReason: "length" })).toThrow(ProtocolValidationError);
  });

  it("normalizeTaskStatus 与 mergeTaskRecord 同终态防倒退与异常统一", () => {
    try {
      normalizeTaskStatus("pending");
      throw new Error("应抛 ProtocolValidationError");
    } catch (err) {
      expect(err).toBeInstanceOf(ProtocolValidationError);
      expect((err as ProtocolValidationError).errorCode).toBe("INVALID_JSON_PAYLOAD");
    }
    expect(() => normalizeTaskStatus(123)).toThrow(ProtocolValidationError);

    const prevFailed = mergeTaskRecord(null, {
      taskUid: "t_f",
      taskType: "report",
      title: "定稿",
      status: "failed",
      stage: "render",
      progressPct: 60,
      summaryPayload: { fixed: 1 }
    });
    expect(() => mergeTaskRecord(prevFailed, { taskUid: "t_f", status: "failed", progressPct: 120 })).toThrow(
      ProtocolValidationError
    );
    const replayed = mergeTaskRecord(prevFailed, {
      taskUid: "t_f",
      taskType: "evil",
      title: "改写",
      status: "failed",
      stage: "evil",
      progressPct: 10,
      errorMessage: "补填错误",
      summaryPayload: { fixed: 99, extra: "ok" },
      updatedAt: "2026-12-19T12:00:00Z"
    });
    expect(replayed.taskType).toBe("report");
    expect(replayed.title).toBe("定稿");
    expect(replayed.stage).toBe("render");
    expect(replayed.progressPct).toBe(60);
    expect(replayed.errorMessage).toBe("补填错误");
    expect(replayed.summaryPayload).toEqual({ fixed: 1, extra: "ok" });
    expect(replayed.updatedAt).toBe("2026-12-19T12:00:00Z");

    const progressed = mergeTaskRecord(replayed, { taskUid: "t_f", status: "failed", progressPct: 85 });
    expect(progressed.progressPct).toBe(85);
  });

  it("占位符清理无悬空删除时必须原样保留 text", () => {
    const untouched = "  前置空行\n\n\n[[chart:ch_ok]]\n\n[[artifact:canvas:a1]]  ";
    expect(stripDanglingChartPlaceholders(untouched, ["ch_ok"])).toBe(untouched);
    expect(stripDanglingArtifactPlaceholders(untouched, ["canvas:a1"])).toBe(untouched);
  });

  it("回归：format/build 字典拒收 snake_case、normalizeGuardSource 拒收非字符串、mergeTaskRecord 拒收非字符串 taskUid", () => {
    expect(() =>
      buildSseFrame(1, "run_started", { run_id: "r1", conversationUid: "c1", mode: "default" })
    ).toThrow(ProtocolValidationError);
    expect(() =>
      formatSseFrame("run_started", { seq: 1, run_id: "r1", conversationUid: "c1", mode: "default" })
    ).toThrow(ProtocolValidationError);

    const fakeRule = { toString: () => "rule" };
    expect(normalizeGuardSource(fakeRule)).toBeNull();
    expect(normalizeGuardSource(123)).toBeNull();
    expect(normalizeGuardSource(["rule"])).toBeNull();

    expect(() =>
      mergeTaskRecord(null, { taskUid: 123 as unknown as string, status: "queued" })
    ).toThrow(ProtocolValidationError);
    const created = mergeTaskRecord(null, { taskUid: "t_valid", status: "queued" });
    expect(() =>
      mergeTaskRecord(created, { taskUid: 123 as unknown as string, status: "running" })
    ).toThrow(ProtocolValidationError);
  });
});
