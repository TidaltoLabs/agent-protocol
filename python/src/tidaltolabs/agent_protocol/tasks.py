"""任务账本、HITL 交互确认（含动态表单/多选）、Token 用量与决策遥测通用模型。"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, StrictBool, model_validator

from tidaltolabs.agent_protocol.messages import PersistedProtocolModel, ProtocolModel


def normalize_task_status(value: Any) -> str:
    """将历史别名 `pending` 归一化为标准初始状态 `queued`。"""
    raw = str(value).strip().lower()
    return "queued" if raw == "pending" else raw


_GUARD_SOURCE_ALIASES: dict[str, Literal["rule", "decision_model", "llm_fallback", "fail_open"]] = {
    "rule": "rule",
    "rule_fast_allow": "rule",
    "fast_path": "rule",
    "safety_lexical": "rule",
    "decision_model": "decision_model",
    "d3": "decision_model",
    "system1_d3": "decision_model",
    "system1": "decision_model",
    "llm_fallback": "llm_fallback",
    "llm": "llm_fallback",
    "safety_semantic": "llm_fallback",
    "fail_open": "fail_open",
}


def normalize_guard_source(
    value: Any,
) -> Literal["rule", "decision_model", "llm_fallback", "fail_open"] | None:
    """将历史/别名守卫来源归一化为标准 `GuardSource`，空值或未知值返回 None（与 TS 端严格对齐）。"""
    if value is None:
        return None
    raw = str(value).strip().lower()
    if not raw:
        return None
    return _GUARD_SOURCE_ALIASES.get(raw)


def _validate_guard_source(value: Any) -> Any:
    """Pydantic 内部前置校验器：命中已知别名时归一化，未知值保留原样交由 Literal 抛出清晰校验错误。"""
    normalized = normalize_guard_source(value)
    return normalized if normalized is not None else value


TaskStatus = Annotated[
    Literal["queued", "running", "succeeded", "failed", "cancelled", "interrupted", "expired"],
    BeforeValidator(normalize_task_status),
]
HitlKind = Literal["clarification", "disambiguation", "approval", "form"]
HitlAction = Literal["confirm", "revise", "cancel"]
HitlFieldType = Literal["text", "textarea", "number", "select", "multiselect", "boolean", "date"]
GuardSource = Annotated[
    Literal["rule", "decision_model", "llm_fallback", "fail_open"],
    BeforeValidator(_validate_guard_source),
]
_TERMINAL_TASK_STATUSES: frozenset[str] = frozenset({"succeeded", "failed", "cancelled", "interrupted", "expired"})


class TurnUsage(ProtocolModel):
    """单轮对话或子代理推理 Token 用量统计（含前缀缓存命中）。"""

    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cached_tokens: int = 0
    cache_hit_pct: float | None = None


class ArtifactRef(PersistedProtocolModel):
    """异步任务生成的产物引用（支持长期保留 expires_at=None）。"""

    artifact_uid: str
    filename: str
    mime_type: str
    size_bytes: int
    storage_key: str
    expires_at: datetime | None = None
    download_url: str | None = None


class AsyncTaskRecord(PersistedProtocolModel):
    """后台异步长任务通用账本记录。"""

    task_uid: str
    task_type: str
    title: str
    status: TaskStatus
    stage: str | None = None
    progress_pct: int = Field(default=0, ge=0, le=100)
    conversation_uid: str | None = None
    owner_id: str | None = None
    worker_id: str | None = None
    artifact: ArtifactRef | None = None
    summary_payload: dict[str, Any] = Field(default_factory=dict)
    error_message: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class HitlOption(PersistedProtocolModel):
    """人机协同暂停卡候选项。"""

    id: str
    label: str
    description: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class HitlFormField(PersistedProtocolModel):
    """HITL 动态结构化表单字段定义。"""

    name: str
    label: str
    field_type: HitlFieldType = "text"
    required: bool = False
    placeholder: str | None = None
    default_value: Any = None
    options: list[HitlOption] = Field(default_factory=list)
    allow_custom: StrictBool = False
    description: str | None = None


def promote_hitl_fields(data: Any) -> Any:
    """将遗留 `metadata.candidates` 与 `metadata.entityType` 统一升格至扁平顶层字段。"""
    if not isinstance(data, Mapping):
        return data
    out = dict(data)
    meta = out.get("metadata")
    if isinstance(meta, Mapping):
        if not out.get("options") and isinstance(meta.get("candidates"), list):
            promoted: list[dict[str, Any]] = []
            for idx, item in enumerate(meta["candidates"]):
                if not isinstance(item, Mapping):
                    continue
                opt_id = str(item.get("id") or item.get("code") or item.get("value") or f"opt_{idx + 1}")
                opt_label = str(item.get("label") or item.get("name") or item.get("title") or opt_id)
                entry: dict[str, Any] = {"id": opt_id, "label": opt_label}
                if item.get("description") is not None:
                    entry["description"] = str(item["description"])
                extra = {
                    str(k): v
                    for k, v in item.items()
                    if k not in {"id", "code", "value", "label", "name", "title", "description"}
                }
                if extra:
                    entry["metadata"] = extra
                promoted.append(entry)
            if promoted:
                out["options"] = promoted
        if not (out.get("entity_type") or out.get("entityType")):
            meta_et = meta.get("entityType") or meta.get("entity_type")
            if meta_et is not None:
                out["entity_type"] = str(meta_et)
    return out


class HitlRequestPayload(PersistedProtocolModel):
    """HITL 交互确认、实体消歧、多选或结构化动态表单请求载荷（默认提供自定义输入出口防卡死）。"""

    request_id: str
    kind: HitlKind
    prompt: str
    entity_type: str | None = None
    options: list[HitlOption] = Field(default_factory=list)
    multi_select: bool = False
    fields: list[HitlFormField] = Field(default_factory=list)
    initial_values: dict[str, Any] = Field(default_factory=dict)
    submit_label: str | None = None
    allow_custom_input: bool = True
    custom_input_label: str | None = None
    custom_input_placeholder: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="before")
    @classmethod
    def _promote_legacy_candidates(cls, value: Any) -> Any:
        return promote_hitl_fields(value)


def merge_task_record(prev: AsyncTaskRecord | None, patch: Mapping[str, Any] | BaseModel) -> AsyncTaskRecord:
    """增量合并异步任务状态帧，保留非空历史字段并拦截终态后迟到的活跃状态回退。"""
    raw = patch.model_dump(by_alias=True, exclude_none=True) if isinstance(patch, BaseModel) else dict(patch)
    task_uid = str(raw.get("taskUid") or raw.get("task_uid") or (prev.task_uid if prev else ""))
    if not task_uid:
        raise ValueError("merge_task_record 需要非空 task_uid / taskUid")

    raw_status = raw.get("status")
    incoming_status = (
        normalize_task_status(raw_status) if raw_status is not None else (prev.status if prev else "queued")
    )
    # 终态单调保护：已进入终态后，任何异态（无论是迟到活跃态还是并发冲突终态）一律冻结保留原终态
    late_active_ignored = (
        prev is not None and prev.status in _TERMINAL_TASK_STATUSES and incoming_status != prev.status
    )
    if late_active_ignored:
        assert prev is not None
        final_status: Any = prev.status
    else:
        final_status = incoming_status

    pct = None if late_active_ignored else (raw.get("progressPct") if "progressPct" in raw else raw.get("progress_pct"))
    if pct is None:
        if final_status == "succeeded":
            pct = 100
        elif prev is not None:
            pct = prev.progress_pct
        else:
            pct = 0

    merged_summary: dict[str, Any] = dict(prev.summary_payload) if prev else {}
    raw_summary = raw.get("summaryPayload") if "summaryPayload" in raw else raw.get("summary_payload")
    if isinstance(raw_summary, Mapping):
        merged_summary.update(raw_summary)

    merged: dict[str, Any] = {
        "task_uid": task_uid,
        "task_type": raw.get("taskType") or raw.get("task_type") or (prev.task_type if prev else "async_job"),
        "title": raw.get("title") or (prev.title if prev else task_uid),
        "status": final_status,
        "stage": (
            (prev.stage if prev else None)
            if late_active_ignored
            else (raw.get("stage") if raw.get("stage") is not None else (prev.stage if prev else None))
        ),
        "progress_pct": int(pct),
        "conversation_uid": (
            raw.get("conversationUid")
            or raw.get("conversation_uid")
            or (prev.conversation_uid if prev else None)
        ),
        "owner_id": (
            raw.get("ownerId")
            or raw.get("owner_id")
            or (prev.owner_id if prev else None)
        ),
        "worker_id": (
            raw.get("workerId")
            or raw.get("worker_id")
            or (prev.worker_id if prev else None)
        ),
        "artifact": (
            (prev.artifact if prev else None)
            if late_active_ignored
            else (raw.get("artifact") if raw.get("artifact") is not None else (prev.artifact if prev else None))
        ),
        "summary_payload": merged_summary,
        "error_message": (
            (prev.error_message if prev else None)
            if late_active_ignored
            else (
                raw.get("errorMessage")
                if raw.get("errorMessage") is not None
                else (
                    raw.get("error_message")
                    if raw.get("error_message") is not None
                    else (prev.error_message if prev else None)
                )
            )
        ),
        "created_at": raw.get("createdAt") or raw.get("created_at") or (prev.created_at if prev else None),
        "updated_at": raw.get("updatedAt") or raw.get("updated_at") or (prev.updated_at if prev else None),
    }
    return AsyncTaskRecord.model_validate(merged)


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
