import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ProtocolValidationError,
  TOOL_RESULT_KINDS,
  buildSseFrame,
  formatSseFrame,
  parseSseFrame,
  type CanonicalMessage,
  type SseEventType,
  type ToolResultBlock,
  type ToolResultKind
} from "../src/index.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const tsDir = path.resolve(testDir, "..");
const fixturesDir = path.resolve(tsDir, "fixtures");

function readJsonFixture<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(fixturesDir, name), "utf8")) as T;
}

describe("v1.2.0-rc.1 TypeScript ToolResultKind 与随包 Golden Fixtures 校验", () => {
  it("TOOL_RESULT_KINDS 导出全部 6 个枚举且缺省 resultKind 不输出键", () => {
    const expected: readonly ToolResultKind[] = [
      "executed",
      "hitl_waiting",
      "hitl_sibling_skipped",
      "cancelled",
      "aborted",
      "pairing_repaired"
    ];
    expect([...TOOL_RESULT_KINDS]).toEqual([...expected]);

    const legacyBlock: ToolResultBlock = {
      type: "tool_result",
      callId: "c1",
      name: "lookup",
      content: "ok",
      isError: false
    };
    const serialized = JSON.parse(JSON.stringify(legacyBlock)) as Record<string, unknown>;
    expect(Object.hasOwn(serialized, "resultKind")).toBe(false);

    const typedBlock: ToolResultBlock = { ...legacyBlock, resultKind: "hitl_sibling_skipped" };
    expect(typedBlock.resultKind).toBe("hitl_sibling_skipped");
  });

  it("ts/package.json 必须正确导出随包 fixtures 并保持 sideEffects: false", () => {
    const pkg = JSON.parse(readFileSync(path.join(tsDir, "package.json"), "utf8")) as {
      version: string;
      sideEffects: boolean;
      files: string[];
      exports: Record<string, unknown>;
    };
    expect(pkg.version).toBe("1.2.0-rc.3");
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.files).toContain("fixtures");
    expect(pkg.exports["./fixtures/sse-events.json"]).toBe("./fixtures/sse-events.json");
    expect(pkg.exports["./fixtures/canonical-messages.json"]).toBe("./fixtures/canonical-messages.json");
    expect(pkg.exports["./fixtures/turn-snapshots.json"]).toBe("./fixtures/turn-snapshots.json");
    expect(pkg.exports["./fixtures/*"]).toBe("./fixtures/*");
  });

  it("随包 sse-events.json 全部合法与非法帧均通过 TS 解析器校验", () => {
    const fx = readJsonFixture<{
      cases: Array<{
        id: string;
        expectValid: boolean;
        frame: string;
        expectedEvent?: string;
        expectedSeq?: number;
        expectedError?: string;
      }>;
    }>("sse-events.json");
    expect(fx.cases.length).toBeGreaterThan(30);
    for (const c of fx.cases) {
      if (c.expectValid) {
        const parsed = parseSseFrame(c.frame);
        expect(parsed.event).toBe(c.expectedEvent);
        expect(parsed.seq).toBe(c.expectedSeq);
      } else {
        try {
          parseSseFrame(c.frame);
          throw new Error(`期望拒绝用例 ${c.id} 但解析通过`);
        } catch (err) {
          expect(err).toBeInstanceOf(ProtocolValidationError);
          expect((err as ProtocolValidationError).errorCode).toBe(c.expectedError);
        }
      }
    }
  });

  it("随包 canonical-messages.json 与 turn-snapshots.json 合法结构与帧流均可被 TS 端解析", () => {
    const msgFx = readJsonFixture<{
      cases: Array<{
        id: string;
        expectValid: boolean;
        expectOmitKeys?: string[];
        message: CanonicalMessage;
      }>;
    }>("canonical-messages.json");
    const validKindSet = new Set<string>(TOOL_RESULT_KINDS);
    for (const c of msgFx.cases) {
      if (c.expectValid) {
        for (const block of c.message.blocks) {
          if (block.type === "tool_result") {
            if (block.resultKind !== undefined && block.resultKind !== null) {
              expect(validKindSet.has(block.resultKind)).toBe(true);
            }
            for (const omitted of c.expectOmitKeys ?? []) {
              expect(Object.hasOwn(block, omitted)).toBe(false);
            }
          }
        }
      } else {
        const hasBadKindOrError = c.message.blocks.some(
          (block) =>
            block.type === "tool_result" &&
            ((block.resultKind !== undefined && block.resultKind !== null && !validKindSet.has(block.resultKind)) ||
              typeof block.isError !== "boolean")
        );
        expect(hasBadKindOrError).toBe(true);
      }
    }

    const snapFx = readJsonFixture<{
      cases: Array<{
        id: string;
        frames: Array<{ event: SseEventType; payload: { seq: number; [key: string]: unknown } }>;
        expectedSnapshot: Record<string, unknown>;
      }>;
    }>("turn-snapshots.json");
    expect(snapFx.cases.length).toBeGreaterThanOrEqual(3);
    for (const c of snapFx.cases) {
      for (const fr of c.frames) {
        const wire = formatSseFrame(fr.event, fr.payload);
        const parsed = parseSseFrame(wire);
        expect(parsed.event).toBe(fr.event);
        expect(parsed.seq).toBe(fr.payload.seq);
        const { seq: seqVal, ...rest } = fr.payload;
        expect(buildSseFrame(seqVal, fr.event, rest).seq).toBe(seqVal);
      }
      expect(c.expectedSnapshot.phase).toBeDefined();
    }
  });
});
