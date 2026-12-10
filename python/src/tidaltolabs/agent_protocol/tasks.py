"""任务账本、HITL 交互确认、Token 用量与决策遥测通用模型。"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import Field

from tidaltolabs.agent_protocol.messages import ProtocolModel

TaskStatus = Literal["queued", "running", "succeeded", "failed", "cancelled", "interrupted"]
HitlKind = Literal["clarification", "approval", "form"]
GuardSource = Literal["rule", "decision_model", "llm_fallback", "fail_open"]


class TurnUsage(ProtocolModel):
    """单轮对话或子代理推理 Token 用量统计（含前缀缓存命中）。"""

    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cached_tokens: int = 0
    cache_hit_pct: float | None = None


class ArtifactRef(ProtocolModel):
    """异步任务生成的产物引用（支持长期保留 expires_at=None）。"""

    artifact_uid: str
    filename: str
    mime_type: str
    size_bytes: int
    storage_key: str
    expires_at: datetime | None = None
    download_url: str | None = None


class AsyncTaskRecord(ProtocolModel):
    """后台异步长任务通用账本记录。"""

    task_uid: str
    task_type: str
    title: str
    status: TaskStatus
    stage: str | None = None
    progress_pct: int = 0
    conversation_uid: str | None = None
    artifact: ArtifactRef | None = None
    summary_payload: dict[str, Any] = Field(default_factory=dict)
    error_message: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class HitlOption(ProtocolModel):
    """人机协同暂停卡候选项。"""

    id: str
    label: str
    description: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class HitlRequestPayload(ProtocolModel):
    """HITL 交互确认或高风险工具审批请求载荷。"""

    request_id: str
    kind: HitlKind
    prompt: str
    options: list[HitlOption] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class DecisionTelemetry(ProtocolModel):
    """System 0 / System 1 控制平面与决策层审计遥测。"""

    system1_ready: bool = False
    guard_source: GuardSource = "fail_open"
    guard_latency_ms: int = 0
    fast_lane_route: str | None = None
    subagent_routing_mode: str | None = None
    routed_packs: list[str] = Field(default_factory=list)
    compacted_layers: list[str] = Field(default_factory=list)
    breaker_tripped_scopes: list[str] = Field(default_factory=list)
