import { describe, expect, it } from "vitest";
import {
  extractArtifactPlaceholders,
  extractChartPlaceholders,
  stripDanglingArtifactPlaceholders,
  stripDanglingChartPlaceholders
} from "../src/index.js";

describe("[[chart:id]] 与 [[artifact:type:id]] 占位符提取与清理", () => {
  it("应正确提取图表 ID 并清理悬空占位符", () => {
    const text = "趋势如下：\n\n[[chart:ch_1]]\n\n\n无效占位符：\n\n[[chart:ch_dead]]\n\n结束。";
    expect(extractChartPlaceholders(text)).toEqual(["ch_1", "ch_dead"]);
    const cleaned = stripDanglingChartPlaceholders(text, ["ch_1"]);
    expect(cleaned).toContain("[[chart:ch_1]]");
    expect(cleaned).not.toContain("[[chart:ch_dead]]");
    expect(cleaned).not.toContain("\n\n\n");
  });

  it("应正确提取并清理 artifact 占位符", () => {
    const text = "见画布：\n[[artifact:canvas:doc_1|title=A]]\n[[artifact:diff:dead]]\n完。";
    expect(extractArtifactPlaceholders(text)).toEqual([
      { artifactType: "canvas", artifactId: "doc_1" },
      { artifactType: "diff", artifactId: "dead" }
    ]);
    const cleaned = stripDanglingArtifactPlaceholders(text, ["canvas:doc_1"]);
    expect(cleaned).toContain("[[artifact:canvas:doc_1|title=A]]");
    expect(cleaned).not.toContain("dead");
  });

  it("空文本应返回空结果", () => {
    expect(extractChartPlaceholders("")).toEqual([]);
    expect(stripDanglingChartPlaceholders("", [])).toBe("");
    expect(extractArtifactPlaceholders("")).toEqual([]);
    expect(stripDanglingArtifactPlaceholders("", [])).toBe("");
  });
});
