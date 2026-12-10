import { describe, expect, it } from "vitest";
import { extractChartPlaceholders, stripDanglingChartPlaceholders } from "../src/index.js";

describe("[[chart:id]] 占位符提取与清理", () => {
  it("应正确提取图表 ID 并清理悬空占位符", () => {
    const text = "趋势如下：\n\n[[chart:ch_1]]\n\n\n无效占位符：\n\n[[chart:ch_dead]]\n\n结束。";
    expect(extractChartPlaceholders(text)).toEqual(["ch_1", "ch_dead"]);
    const cleaned = stripDanglingChartPlaceholders(text, ["ch_1"]);
    expect(cleaned).toContain("[[chart:ch_1]]");
    expect(cleaned).not.toContain("[[chart:ch_dead]]");
    expect(cleaned).not.toContain("\n\n\n");
  });

  it("空文本应返回空结果", () => {
    expect(extractChartPlaceholders("")).toEqual([]);
    expect(stripDanglingChartPlaceholders("", [])).toBe("");
  });
});
