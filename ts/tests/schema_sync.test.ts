import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROTOCOL_SCHEMA } from "../src/_schema.generated.js";
import {
  ALLOWED_EVENTS,
  ALLOWED_TRANSITIONS,
  FINISH_REASONS,
  GUARD_SOURCES,
  TASK_STATUSES,
  TERMINAL_TASK_STATUSES,
  TERMINAL_TURN_PHASES,
  TURN_PHASES
} from "../src/index.js";

describe("单一事实源 Schema 同步与包约束校验", () => {
  it("PROTOCOL_SCHEMA 必须与 schema/protocol-v1.schema.json 严格一致且不含 node:* 依赖", () => {
    const testDir = path.dirname(fileURLToPath(import.meta.url));
    const tsDir = path.resolve(testDir, "..");
    const schemaPath = path.resolve(tsDir, "../schema/protocol-v1.schema.json");
    const rawSource = JSON.parse(readFileSync(schemaPath, "utf8")) as Record<string, unknown>;
    expect(PROTOCOL_SCHEMA).toEqual(rawSource);

    const generatedSrc = readFileSync(path.resolve(tsDir, "src/_schema.generated.ts"), "utf8");
    expect(generatedSrc).not.toContain("node:");

    const pkg = JSON.parse(readFileSync(path.resolve(tsDir, "package.json"), "utf8")) as {
      sideEffects?: boolean;
      dependencies?: Record<string, string>;
    };
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.dependencies).toBeUndefined();
  });

  it("8 组核心导出常量必须与单一事实源 Schema 100% 对等", () => {
    const defs = PROTOCOL_SCHEMA.$defs;
    expect([...ALLOWED_EVENTS]).toEqual([...defs.SseEventType.enum]);
    expect([...TURN_PHASES]).toEqual([...defs.TurnPhase.enum]);
    expect([...TERMINAL_TURN_PHASES].sort()).toEqual([...defs.TerminalTurnPhase.enum].sort());
    expect(
      Object.fromEntries(Object.entries(ALLOWED_TRANSITIONS).map(([k, v]) => [k, [...v].sort()]))
    ).toEqual(
      Object.fromEntries(Object.entries(PROTOCOL_SCHEMA["x-allowedTransitions"]).map(([k, v]) => [k, [...v].sort()]))
    );
    expect([...FINISH_REASONS]).toEqual([...defs.FinishReason.enum]);
    expect([...TASK_STATUSES]).toEqual([...defs.TaskStatus.enum]);
    expect([...TERMINAL_TASK_STATUSES].sort()).toEqual([...defs.TerminalTaskStatus.enum].sort());
    expect([...GUARD_SOURCES]).toEqual([...defs.GuardSource.enum]);
  });
});
