"""任务账本、HITL 交互确认（含动态表单/多选）、Token 用量与决策遥测通用模型。"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, StrictBool, StrictInt

from tidaltolabs.agent_protocol.messages import PersistedProtocolModel, ProtocolModel

_VALID_TASK_STATUSES: frozenset[str] = frozenset({
    "queued",
    "running",
    "succeeded",
    "failed",
    "cancelled",
    "interrupted",
    "expired",
})
_VALID_GUARD_SOURCES: frozenset[str] = frozenset({
    "rule",
    "decision_model",
    "llm_fallback",
    "fail_open",
})


def normalize_task_status(value: Any) -> str:
    """将 TaskStatus 输入归一化为标准小写枚举，非法值抛出 ValueError（与 TS 端同源）。"""
    raw = str(value).strip().lower()
    if raw not in _VALID_TASK_STATUSES:
        raise ValueError(f"非法 TaskStatus: {value!r}")
    return raw


def normalize_guard_source(
    value: Any,
) -> Literal["rule", "decision_model", "llm_fallback", "fail_open"] | None:
    """校验并归一化标准 `GuardSource`，空值或未知值返回 None（与 TS 端严格对齐）。"""
    if value is None:
        return None
    raw = str(value).strip().lower()
    if not raw or raw not in _VALID_GUARD_SOURCES:
        return None
    return raw  # type: ignore[return-value]


def _validate_guard_source(value: Any) -> Any:
    """Pydantic 内部前置校验器：合法值做去空白/小写归一化，非法值保留原样交由 Literal 报错。"""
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
    size_bytes: StrictInt = Field(ge=0)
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
    progress_pct: StrictInt = Field(default=0, ge=0, le=100)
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

    id: str = Field(min_length=1)
    label: str
    description: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class HitlFormField(PersistedProtocolModel):
    """HITL 动态结构化表单字段定义。"""

    name: str
    label: str
    field_type: HitlFieldType = "text"
    required: StrictBool = False
    placeholder: str | None = None
    default_value: Any = None
    options: list[HitlOption] = Field(default_factory=list)
    allow_custom: StrictBool = False
    description: str | None = None


class HitlRequestPayload(PersistedProtocolModel):
    """HITL 交互确认、实体消歧、多选或结构化动态表单请求载荷（默认提供自定义输入出口防卡死）。"""

    request_id: str
    kind: HitlKind
    prompt: str
    entity_type: str | None = None
    options: list[HitlOption] = Field(default_factory=list)
    multi_select: StrictBool = False
    fields: list[HitlFormField] = Field(default_factory=list)
    initial_values: dict[str, Any] = Field(default_factory=dict)
    submit_label: str | None = None
    allow_custom_input: StrictBool = True
    custom_input_label: str | None = None
    custom_input_placeholder: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class HitlResolution(ProtocolModel):
    """HITL 交互暂停卡用户回传决议载荷（与 TypeScript 端同源）。"""

    request_id: str
    selected_option_id: str | None = None
    selected_option_ids: list[str] = Field(default_factory=list)
    approved: StrictBool | None = None
    action: HitlAction | None = None
    custom_input: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


_MISSING = object()


def _pick_patch_key(raw: Mapping[str, Any], camel_key: str, snake_key: str) -> Any:
    """统一读取补丁中的标准 camelCase（或内部 snake_case）字段，缺失返回 _MISSING。"""
    if camel_key in raw:
        return raw[camel_key]
    if snake_key in raw:
        return raw[snake_key]
    return _MISSING


def _pick_non_empty_str(patch_val: Any, prev_val: Any, default: Any = None) -> Any:
    """若补丁提供非空字符串则返回新值，否则保留已有非空历史值（与 TS 端完全同构）。"""
    if patch_val is not _MISSING and patch_val is not None:
        if isinstance(patch_val, str):
            if patch_val != "":
                return patch_val
        else:
            return patch_val
    return prev_val if prev_val is not None else default


def merge_task_record(prev: AsyncTaskRecord | None, patch: Mapping[str, Any] | BaseModel) -> AsyncTaskRecord:
    """增量合并异步任务状态帧，保留非空历史字段并拦截终态后迟到的状态/元数据回退。"""
    raw = patch.model_dump(by_alias=True, exclude_none=True) if isinstance(patch, BaseModel) else dict(patch)
    raw_task_uid = _pick_patch_key(raw, "taskUid", "task_uid")
    task_uid = str(_pick_non_empty_str(raw_task_uid, prev.task_uid if prev else "", ""))
    if not task_uid:
        raise ValueError("merge_task_record 需要非空 task_uid / taskUid")

    raw_status = raw.get("status")
    incoming_status = (
        normalize_task_status(raw_status) if raw_status is not None else (prev.status if prev else "queued")
    )
    # 终态单调保护：已进入终态后，任何异态（无论是迟到活跃态还是并发冲突终态）一律冻结保留原终态及元数据
    late_active_ignored = (
        prev is not None and prev.status in _TERMINAL_TASK_STATUSES and incoming_status != prev.status
    )
    if late_active_ignored:
        assert prev is not None
        final_status: Any = prev.status
    else:
        final_status = incoming_status

    raw_pct = _pick_patch_key(raw, "progressPct", "progress_pct")
    pct: Any = None if (late_active_ignored or raw_pct is _MISSING) else raw_pct
    if pct is None:
        if final_status == "succeeded":
            pct = 100
        elif prev is not None:
            pct = prev.progress_pct
        else:
            pct = 0
    elif isinstance(pct, bool) or not isinstance(pct, int) or pct < 0 or pct > 100:
        raise ValueError(f"progressPct 必须为 0~100 之间的整数，收到: {pct!r}")

    merged_summary: dict[str, Any] = dict(prev.summary_payload) if prev else {}
    if not late_active_ignored:
        raw_summary = _pick_patch_key(raw, "summaryPayload", "summary_payload")
        if isinstance(raw_summary, Mapping):
            merged_summary.update(raw_summary)

    raw_task_type = _pick_patch_key(raw, "taskType", "task_type")
    raw_title = raw["title"] if "title" in raw else _MISSING
    raw_conv_uid = _pick_patch_key(raw, "conversationUid", "conversation_uid")
    raw_owner_id = _pick_patch_key(raw, "ownerId", "owner_id")
    raw_worker_id = _pick_patch_key(raw, "workerId", "worker_id")
    raw_stage = raw["stage"] if "stage" in raw else _MISSING
    raw_artifact = raw["artifact"] if "artifact" in raw else _MISSING
    raw_err = _pick_patch_key(raw, "errorMessage", "error_message")
    raw_created_at = _pick_patch_key(raw, "createdAt", "created_at")
    raw_updated_at = _pick_patch_key(raw, "updatedAt", "updated_at")

    merged: dict[str, Any] = {
        "task_uid": task_uid,
        "task_type": (
            (prev.task_type if prev else "async_job")
            if late_active_ignored
            else _pick_non_empty_str(raw_task_type, prev.task_type if prev else None, "async_job")
        ),
        "title": (
            (prev.title if prev else task_uid)
            if late_active_ignored
            else _pick_non_empty_str(raw_title, prev.title if prev else None, task_uid)
        ),
        "status": final_status,
        "stage": (
            (prev.stage if prev else None)
            if late_active_ignored
            else (raw_stage if raw_stage is not _MISSING and raw_stage is not None else (prev.stage if prev else None))
        ),
        "progress_pct": pct,
        "conversation_uid": (
            (prev.conversation_uid if prev else None)
            if late_active_ignored
            else _pick_non_empty_str(raw_conv_uid, prev.conversation_uid if prev else None, None)
        ),
        "owner_id": (
            (prev.owner_id if prev else None)
            if late_active_ignored
            else _pick_non_empty_str(raw_owner_id, prev.owner_id if prev else None, None)
        ),
        "worker_id": (
            (prev.worker_id if prev else None)
            if late_active_ignored
            else _pick_non_empty_str(raw_worker_id, prev.worker_id if prev else None, None)
        ),
        "artifact": (
            (prev.artifact if prev else None)
            if late_active_ignored
            else (
                raw_artifact
                if raw_artifact is not _MISSING and raw_artifact is not None
                else (prev.artifact if prev else None)
            )
        ),
        "summary_payload": merged_summary,
        "error_message": (
            (prev.error_message if prev else None)
            if late_active_ignored
            else (
                raw_err
                if raw_err is not _MISSING and raw_err is not None
                else (prev.error_message if prev else None)
            )
        ),
        "created_at": (
            (prev.created_at if prev else None)
            if late_active_ignored
            else _pick_non_empty_str(raw_created_at, prev.created_at if prev else None, None)
        ),
        "updated_at": (
            (prev.updated_at if prev else None)
            if late_active_ignored
            else _pick_non_empty_str(raw_updated_at, prev.updated_at if prev else None, None)
        ),
    }
    return AsyncTaskRecord.model_validate(merged)


class DecisionTelemetry(ProtocolModel):
    """System 0 / System 1 控制平面与决策层审计遥测。"""

    system1_ready: bool = False
    guard_verdict: str | None = None
    guard_source: GuardSource = "fail_open"
    guard_latency_ms: int = Field(default=0, ge=0)
    model_slot: str | None = None
    provider_id: str | None = None
    llm_calls: int = Field(default=0, ge=0)
    fast_lane_route: str | None = None
    subagent_routing_mode: str | None = None
    routed_packs: list[str] = Field(default_factory=list)
    compacted_layers: list[str] = Field(default_factory=list)
    breaker_tripped_scopes: list[str] = Field(default_factory=list)
