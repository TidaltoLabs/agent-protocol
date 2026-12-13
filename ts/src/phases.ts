import { InvalidTransitionError } from "./errors.js";

/** 水平触发状态机 12 态阶段常量列表（与 Python 端单一事实源同源） */
export const TURN_PHASES = [
  "ingress",
  "route",
  "reconcile",
  "call_llm",
  "act_tools",
  "exit_gate",
  "synthesis",
  "parked_hitl",
  "finalize",
  "done",
  "failed",
  "cancelled"
] as const;

export type TurnPhase = (typeof TURN_PHASES)[number];

const TURN_PHASE_SET: ReadonlySet<string> = new Set(TURN_PHASES);

/** 终态阶段集合（终态零出边） */
export const TERMINAL_TURN_PHASES: ReadonlySet<TurnPhase> = new Set([
  "done",
  "failed",
  "cancelled",
  "parked_hitl"
]);

/** 合法阶段跃迁邻接表（与 Python 端 ALLOWED_TRANSITIONS 100% 一致） */
export const ALLOWED_TRANSITIONS: Readonly<Record<TurnPhase, ReadonlySet<TurnPhase>>> = {
  ingress: new Set<TurnPhase>(["route", "finalize", "failed", "cancelled"]),
  route: new Set<TurnPhase>(["reconcile", "parked_hitl", "finalize", "failed", "cancelled"]),
  reconcile: new Set<TurnPhase>(["call_llm", "synthesis", "finalize", "failed", "cancelled"]),
  call_llm: new Set<TurnPhase>(["act_tools", "exit_gate", "finalize", "failed", "cancelled"]),
  act_tools: new Set<TurnPhase>(["reconcile", "parked_hitl", "synthesis", "finalize", "failed", "cancelled"]),
  exit_gate: new Set<TurnPhase>(["reconcile", "synthesis", "finalize", "failed", "cancelled"]),
  synthesis: new Set<TurnPhase>(["finalize", "failed", "cancelled"]),
  finalize: new Set<TurnPhase>(["done", "cancelled", "failed", "parked_hitl"]),
  done: new Set<TurnPhase>(),
  failed: new Set<TurnPhase>(),
  cancelled: new Set<TurnPhase>(),
  parked_hitl: new Set<TurnPhase>()
};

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
