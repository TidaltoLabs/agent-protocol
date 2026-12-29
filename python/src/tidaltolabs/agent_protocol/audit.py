"""Agent Loop 标准化可观测审计契约（单轮决策遥测与工具/越权调用审计）。"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import Field, field_validator

from tidaltolabs.agent_protocol.messages import IsoDateTime, PersistedProtocolModel
from tidaltolabs.agent_protocol.phases import TurnPhase
from tidaltolabs.agent_protocol.tasks import GuardSource

TurnAuditStatus = Literal["succeeded", "failed", "cancelled", "hitl_paused", "refused"]
ToolAuditStatus = Literal["ok", "warn", "error", "cached", "blocked"]


class TurnAuditRecord(PersistedProtocolModel):
    """单轮对话与 System 0/1/2 决策控制面遥测审计记录。"""

    run_id: str
    conversation_uid: str
    user_id: str
    principal: str | None = None
    mode: str = "default"
    status: TurnAuditStatus = "succeeded"
    finish_reason: str | None = None
    reason_detail: str | None = None
    total_steps: int = Field(default=0, ge=0)
    tool_call_count: int = Field(default=0, ge=0)
    subagent_count: int = Field(default=0, ge=0)
    latency_ms: int = Field(default=0, ge=0)
    ttft_ms: int | None = Field(default=None, ge=0)
    prompt_tokens: int = Field(default=0, ge=0)
    completion_tokens: int = Field(default=0, ge=0)
    total_tokens: int = Field(default=0, ge=0)
    cached_tokens: int = Field(default=0, ge=0)
    reasoning_tokens: int = Field(default=0, ge=0)
    model_slot: str | None = None
    provider_id: str | None = None
    system1_ready: bool = False
    guard_verdict: str | None = None
    guard_source: GuardSource | None = None
    guard_latency_ms: int = Field(default=0, ge=0)
    fast_lane_route: str | None = None
    compacted_layers: list[str] = Field(default_factory=list)
    tripped_scopes: list[str] = Field(default_factory=list)
    error_code: str | None = None
    error_message: str | None = None
    phase: TurnPhase | None = None
    transition_count: int = Field(default=0, ge=0)
    telemetry: dict[str, Any] = Field(default_factory=dict)
    # v1.3 可选 Checkpoint 溯源字段（缺省 None 时 exclude_none=True 零 diff）
    runtime_key: str | None = None
    checkpoint_id: str | None = None
    checkpoint_sha: str | None = None
    created_at: IsoDateTime | None = None

    @field_validator("guard_source", mode="before")
    @classmethod
    def _coerce_empty_guard_source(cls, value: Any) -> Any:
        """进入 Union 校验前将空串/空白统一折为 None，避免 Pydantic v2 Union 校验崩溃。"""
        if value is None:
            return None
        if isinstance(value, str) and not value.strip():
            return None
        return value


class ToolAuditRecord(PersistedProtocolModel):
    """主循环及 Subagent 工具调用、越权拦截与脱敏观测审计记录。"""

    audit_uid: str
    run_id: str
    conversation_uid: str
    message_uid: str | None = None
    user_id: str
    mode: str = "default"
    step_id: str = ""
    parent_step_id: str | None = None
    subagent_id: str | None = None
    phase: str = ""
    tool_name: str
    pack: str = "core"
    risk_level: str = "read"
    status: ToolAuditStatus = "ok"
    ok: bool = True
    masked: bool = False
    guard_passed: bool | None = None
    retry_count: int = Field(default=0, ge=0)
    latency_ms: int = Field(default=0, ge=0)
    error_code: str | None = None
    reject_reason: str | None = None
    args_summary: dict[str, Any] = Field(default_factory=dict)
    result_summary: dict[str, Any] = Field(default_factory=dict)
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: IsoDateTime | None = None
