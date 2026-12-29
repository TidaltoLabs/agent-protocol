"""TurnSnapshot 快照数据模型与纯归约辅助函数。"""

from __future__ import annotations

import json
from typing import Any, Literal

from pydantic import Field

from tidaltolabs.agent_protocol._wire import _assert_json_finite, _json_default
from tidaltolabs.agent_protocol.event_payloads import CustomArtifactPayload
from tidaltolabs.agent_protocol.messages import PersistedProtocolModel
from tidaltolabs.agent_protocol.phases import TurnPhase
from tidaltolabs.agent_protocol.tasks import AsyncTaskRecord, HitlRequestPayload

TurnSnapshotStatus = Literal[
    "idle",
    "streaming",
    "awaiting_hitl",
    "completed",
    "cancelled",
    "refused",
    "error",
]


class TransitionRecord(PersistedProtocolModel):
    """水平触发状态机跃迁标准记录（供 TurnSnapshot、审计与评测追踪通用）。"""

    from_phase: TurnPhase
    to_phase: TurnPhase
    step: int = Field(default=0, ge=0)
    reason: str = ""
    timestamp_ms: int | None = Field(default=None, ge=0)
    metadata: dict[str, Any] = Field(default_factory=dict)


class SnapshotSubagentStepRecord(PersistedProtocolModel):
    """快照内嵌的子代理执行步骤记录（支持 Depth=0/1 同构展示字段）。"""

    step_id: str
    subagent_id: str
    subagent_title: str
    title: str
    status: Literal["running", "ok", "error", "cached", "blocked", "warn"]
    step_index: int | None = Field(default=None, ge=0)
    phase: str | None = None
    category: str | None = None
    summary: str | None = None
    tool_name: str | None = None
    latency_ms: int | None = Field(default=None, ge=0)
    ok: bool | None = None
    error_code: str | None = None
    args_summary: dict[str, Any] | None = None
    result_summary: dict[str, Any] | None = None


class SnapshotStepRetryRecord(PersistedProtocolModel):
    """快照内嵌的工具或护栏自愈重试记录。"""

    attempt: int = Field(ge=1)
    max_attempts: int = Field(ge=1)
    reason_code: str
    reason_text: str = ""
    fix_hint: str = ""


class SnapshotStepRecord(PersistedProtocolModel):
    """快照内嵌的主循环步骤卡片记录。"""

    step_id: str
    tool_name: str
    title: str
    stage: str | None = None
    step_index: int | None = None
    phase: str | None = None
    category: str | None = None
    tool_call_id: str | None = None
    parent_step_id: str | None = None
    subagent_id: str | None = None
    subagent_title: str | None = None
    status: Literal["running", "ok", "error", "cached", "blocked", "warn"] = "ok"
    latency_ms: int = 0
    ok: bool | None = None
    summary: str | None = None
    error_code: str | None = None
    args_summary: dict[str, Any] | None = None
    result_summary: dict[str, Any] | None = None
    masked: bool = False
    hidden: bool = False
    is_meta: bool = False
    retries: list[SnapshotStepRetryRecord] = Field(default_factory=list)
    subagent_steps: list[SnapshotSubagentStepRecord] = Field(default_factory=list)


class CustomArtifactRecord(PersistedProtocolModel):
    """持久化或流式汇总后的开放自定义交付物记录。"""

    artifact_id: str
    artifact_type: str
    title: str = ""
    data: dict[str, Any] = Field(default_factory=dict)
    schema_version: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class TurnSnapshot(PersistedProtocolModel):
    """流式态与历史回放态 100% 同构的单轮对话完整快照。"""

    run_id: str = ""
    conversation_uid: str = ""
    mode: str = "default"
    status: TurnSnapshotStatus = "completed"
    finish_reason: str | None = None
    reason_detail: str | None = None
    thinking_text: str = ""
    thinking_elapsed_ms: int = 0
    content: str = ""
    clean_content: str = ""
    steps: list[SnapshotStepRecord] = Field(default_factory=list)
    charts: list[dict[str, Any]] = Field(default_factory=list)
    custom_artifacts: list[CustomArtifactRecord] = Field(default_factory=list)
    evidence_tables: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    evidence_meta: dict[str, Any] = Field(default_factory=dict)
    context_compacted: dict[str, Any] | None = None
    pending_hitl: HitlRequestPayload | None = None
    tasks: list[AsyncTaskRecord] = Field(default_factory=list)
    usage: dict[str, Any] = Field(default_factory=dict)
    telemetry: dict[str, Any] | None = None
    total_ms: int | None = None
    total_steps: int | None = None
    error: dict[str, Any] | None = None
    phase: TurnPhase | None = None
    transitions: list[TransitionRecord] = Field(default_factory=list)
    # v1.3 可选 Checkpoint 溯源字段（Pin-on-Ingress 透传，缺省 None 时 exclude_none=True 零 diff）
    runtime_key: str | None = None
    checkpoint_id: str | None = None
    checkpoint_sha: str | None = None


def _citation_signature(citation: dict[str, Any]) -> str:
    """计算引用条目的规范化 JSON 去重键（键名排序、无多余空白，禁非有限数与循环引用）。"""
    _assert_json_finite(citation, "$.citation")
    return json.dumps(
        citation,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
        default=_json_default,
    )


def _merge_custom_artifact(
    existing: CustomArtifactRecord | None,
    payload: CustomArtifactPayload,
) -> CustomArtifactRecord:
    """按 replace / merge / append 三种语义增量归约自定义交付物。"""
    incoming_data = dict(payload.data)
    if existing is None or payload.mode == "replace":
        return CustomArtifactRecord(
            artifact_id=payload.artifact_id,
            artifact_type=payload.artifact_type,
            title=payload.title or (existing.title if existing else ""),
            data=incoming_data,
            schema_version=payload.schema_version if payload.schema_version is not None else (
                existing.schema_version if existing else None
            ),
            metadata={**(existing.metadata if existing else {}), **payload.metadata},
        )

    next_data = dict(existing.data)
    if payload.mode == "merge":
        next_data.update(incoming_data)
    elif payload.mode == "append":
        old_items = next_data.get("items")
        new_items = incoming_data.get("items")
        if isinstance(old_items, list) and isinstance(new_items, list):
            next_data["items"] = [*old_items, *new_items]
        for k, v in incoming_data.items():
            if k == "items" and isinstance(old_items, list) and isinstance(new_items, list):
                continue
            if k in next_data and isinstance(next_data[k], str) and isinstance(v, str):
                next_data[k] = next_data[k] + v
            elif k in next_data and isinstance(next_data[k], list) and isinstance(v, list):
                next_data[k] = [*next_data[k], *v]
            else:
                next_data[k] = v

    return CustomArtifactRecord(
        artifact_id=payload.artifact_id,
        artifact_type=payload.artifact_type or existing.artifact_type,
        title=payload.title or existing.title,
        data=next_data,
        schema_version=payload.schema_version if payload.schema_version is not None else existing.schema_version,
        metadata={**existing.metadata, **payload.metadata},
    )


def _align_status_with_terminal_phase(
    phase: TurnPhase,
    current_status: TurnSnapshotStatus,
    finish_reason: str | None = None,
) -> TurnSnapshotStatus:
    """将快照 status 与既定终态 phase 严格对齐，避免出现 status='completed'/phase='failed' 分裂快照。"""
    if phase == "failed":
        return "error"
    if phase == "cancelled":
        return "cancelled"
    if phase == "parked_hitl":
        return "awaiting_hitl"
    if finish_reason == "refused" or current_status == "refused":
        return "refused"
    return "completed"
