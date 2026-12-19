import { PROTOCOL_SCHEMA } from "./_schema.generated.js";
import { InvalidTransitionError } from "./errors.js";

/** 水平触发状态机 12 态阶段常量列表（派生自单一事实源 Schema） */
export const TURN_PHASES = PROTOCOL_SCHEMA.$defs.TurnPhase.enum;

export type TurnPhase = (typeof TURN_PHASES)[number];

const TURN_PHASE_SET: ReadonlySet<string> = new Set(TURN_PHASES);

/** 终态阶段集合（终态零出边，派生自单一事实源 Schema） */
export const TERMINAL_TURN_PHASES: ReadonlySet<TurnPhase> = new Set<TurnPhase>(
  PROTOCOL_SCHEMA.$defs.TerminalTurnPhase.enum
);

/** 合法阶段跃迁邻接表（派生自单一事实源 Schema，与 Python 端 100% 一致） */
export const ALLOWED_TRANSITIONS: Readonly<Record<TurnPhase, ReadonlySet<TurnPhase>>> = Object.fromEntries(
  TURN_PHASES.map((phase) => [phase, new Set<TurnPhase>(PROTOCOL_SCHEMA["x-allowedTransitions"][phase])])
) as unknown as Readonly<Record<TurnPhase, ReadonlySet<TurnPhase>>>;

/** 判断任意值是否为合法的 12 态 TurnPhase */
export function isTurnPhase(value: unknown): value is TurnPhase {
  return typeof value === "string" && TURN_PHASE_SET.has(value);
}

/** 判断从 fromPhase 跃迁至 toPhase 是否在合法白名单内 */
export function isAllowedTransition(fromPhase: string, toPhase: string): boolean {
  if (!isTurnPhase(fromPhase) || !isTurnPhase(toPhase)) {
    return false;
  }
  return ALLOWED_TRANSITIONS[fromPhase].has(toPhase);
}

/** 校验状态跃迁合法性；非法或终态出边时抛出 InvalidTransitionError */
export function validateTransition(fromPhase: string, toPhase: string): void {
  if (!isTurnPhase(fromPhase)) {
    throw new InvalidTransitionError(String(fromPhase), String(toPhase), `非法来源阶段: ${String(fromPhase)}`);
  }
  if (!isTurnPhase(toPhase)) {
    throw new InvalidTransitionError(fromPhase, String(toPhase), `非法目标阶段: ${String(toPhase)}`);
  }
  if (!ALLOWED_TRANSITIONS[fromPhase].has(toPhase)) {
    throw new InvalidTransitionError(fromPhase, toPhase);
  }
}
