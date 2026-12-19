"""水平触发状态机 12 态阶段枚举与合法跃迁矩阵单一事实源。"""

from __future__ import annotations

from typing import Any, Literal, TypeGuard, cast

from tidaltolabs.agent_protocol._schema import load_protocol_schema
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

_SCHEMA = load_protocol_schema()
_DEFS: dict[str, Any] = _SCHEMA["$defs"]

TURN_PHASES: tuple[TurnPhase, ...] = tuple(cast(list[TurnPhase], _DEFS["TurnPhase"]["enum"]))

_TURN_PHASE_SET: frozenset[str] = frozenset(TURN_PHASES)

TERMINAL_TURN_PHASES: frozenset[TurnPhase] = frozenset(
    cast(list[TurnPhase], _DEFS["TerminalTurnPhase"]["enum"])
)

ALLOWED_TRANSITIONS: dict[TurnPhase, frozenset[TurnPhase]] = {
    cast(TurnPhase, from_phase): frozenset(cast(list[TurnPhase], to_phases))
    for from_phase, to_phases in _SCHEMA["x-allowedTransitions"].items()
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
