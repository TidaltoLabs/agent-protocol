"""水平触发状态机 12 态阶段枚举与合法跃迁矩阵单一事实源。"""

from __future__ import annotations

from typing import Any, Literal, TypeGuard

from tidaltolabs.agent_protocol.errors import InvalidTransitionError

TurnPhase = Literal[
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
    "cancelled",
]

TURN_PHASES: tuple[TurnPhase, ...] = (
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
    "cancelled",
)

_TURN_PHASE_SET: frozenset[str] = frozenset(TURN_PHASES)

TERMINAL_TURN_PHASES: frozenset[TurnPhase] = frozenset({
    "done",
    "failed",
    "cancelled",
    "parked_hitl",
})

ALLOWED_TRANSITIONS: dict[TurnPhase, frozenset[TurnPhase]] = {
    "ingress": frozenset({"route", "finalize", "failed", "cancelled"}),
    "route": frozenset({"reconcile", "parked_hitl", "finalize", "failed", "cancelled"}),
    "reconcile": frozenset({"call_llm", "synthesis", "finalize", "failed", "cancelled"}),
    "call_llm": frozenset({"act_tools", "exit_gate", "finalize", "failed", "cancelled"}),
    "act_tools": frozenset({"reconcile", "parked_hitl", "synthesis", "finalize", "failed", "cancelled"}),
    "exit_gate": frozenset({"reconcile", "synthesis", "finalize", "failed", "cancelled"}),
    "synthesis": frozenset({"finalize", "failed", "cancelled"}),
    "finalize": frozenset({"done", "cancelled", "failed", "parked_hitl"}),
    "done": frozenset(),
    "failed": frozenset(),
    "cancelled": frozenset(),
    "parked_hitl": frozenset(),
}


def is_turn_phase(value: Any) -> TypeGuard[TurnPhase]:
    """判断给定值是否为合法的 12 态 TurnPhase 标识。"""
    return isinstance(value, str) and value in _TURN_PHASE_SET


def is_allowed_transition(from_phase: str, to_phase: str) -> bool:
    """判断从 `from_phase` 到 `to_phase` 是否在合法状态跃迁白名单内。"""
    if not is_turn_phase(from_phase) or not is_turn_phase(to_phase):
        return False
    return to_phase in ALLOWED_TRANSITIONS[from_phase]


def validate_transition(from_phase: str, to_phase: str) -> None:
    """校验阶段跃迁合法性；非法或终态出边时抛出 `InvalidTransitionError`。"""
    if not is_turn_phase(from_phase):
        raise InvalidTransitionError(str(from_phase), str(to_phase), f"非法来源阶段: {from_phase!r}")
    if not is_turn_phase(to_phase):
        raise InvalidTransitionError(from_phase, str(to_phase), f"非法目标阶段: {to_phase!r}")
    if to_phase not in ALLOWED_TRANSITIONS[from_phase]:
        raise InvalidTransitionError(from_phase, to_phase)
