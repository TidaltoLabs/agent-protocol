import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { normalizeIsoDateTime } from "../src/_datetime.js";
import {
  ProtocolValidationError,
  TERMINAL_TASK_STATUSES,
  formatSseFrame,
  mergeTaskRecord,
  parseSseFrame
} from "../src/index.js";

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
