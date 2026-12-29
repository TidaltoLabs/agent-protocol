"""任务账本、HITL 交互确认（含动态表单/多选）、Token 用量与决策遥测通用模型。"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Annotated, Any, Literal, cast

from pydantic import (
    BaseModel,
    BeforeValidator,
    Field,
    StrictBool,
    StrictInt,
    ValidationError,
    field_validator,
    model_validator,
)

from tidaltolabs.agent_protocol._schema import load_protocol_schema
from tidaltolabs.agent_protocol.errors import ProtocolValidationError
from tidaltolabs.agent_protocol.messages import IsoDateTime, PersistedProtocolModel, ProtocolModel

_DEFS: dict[str, Any] = load_protocol_schema()["$defs"]

TASK_STATUSES: tuple[str, ...] = tuple(cast(list[str], _DEFS["TaskStatus"]["enum"]))
TERMINAL_TASK_STATUSES: frozenset[str] = frozenset(cast(list[str], _DEFS["TerminalTaskStatus"]["enum"]))
GUARD_SOURCES: tuple[str, ...] = tuple(cast(list[str], _DEFS["GuardSource"]["enum"]))

_VALID_TASK_STATUSES: frozenset[str] = frozenset(TASK_STATUSES)
_VALID_GUARD_SOURCES: frozenset[str] = frozenset(GUARD_SOURCES)


def normalize_task_status(value: Any) -> str:
    """将 TaskStatus 输入归一化为标准小写枚举，非法值抛出 ProtocolValidationError（与 TS 端同源）。

    参数:
        value: 原始任务状态输入。

    返回:
        归一化后的标准小写任务状态字符串。

    异常:
        ProtocolValidationError: 错误码为 `INVALID_JSON_PAYLOAD`（继承 `ValueError`）。
    """
    if not isinstance(value, str):
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"非法 TaskStatus: {value!r}")
    raw = value.strip().lower()
    if raw not in _VALID_TASK_STATUSES:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"非法 TaskStatus: {value!r}")
    return raw


def normalize_guard_source(
    value: Any,
) -> Literal["rule", "decision_model", "llm_fallback", "fail_open"] | None:
    """校验并归一化标准 `GuardSource`，非字符串、空值或未知值返回 None（与 TS 端严格对齐）。"""
    if not isinstance(value, str):
        return None
    raw = value.strip().lower()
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


class TurnUsage(ProtocolModel):
    """单轮对话或子代理推理 Token 用量统计（含前缀缓存命中，校验对齐 `$defs.DoneUsage`）。"""

    prompt_tokens: StrictInt = Field(default=0, ge=0)
    completion_tokens: StrictInt = Field(default=0, ge=0)
    total_tokens: StrictInt = Field(default=0, ge=0)
    cached_tokens: StrictInt = Field(default=0, ge=0)
    reasoning_tokens: StrictInt = Field(default=0, ge=0)
    cache_hit_pct: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    @field_validator("cache_hit_pct", mode="before")
    @classmethod
    def _reject_bool_cache_hit_pct(cls, value: Any) -> Any:
        """拒收布尔值与非数值（含数字字符串）传入 `cache_hit_pct`，与 `$defs.DoneUsage` 保持严格同源。"""
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("cache_hit_pct 必须为非负有限数值或 null，不允许布尔值或字符串")
        return value


class ArtifactRef(PersistedProtocolModel):
    """异步任务生成的产物引用（支持长期保留 expires_at=None）。"""

    artifact_uid: str
    filename: str
    mime_type: str
    size_bytes: StrictInt = Field(ge=0)
    storage_key: str
    expires_at: IsoDateTime | None = None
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
    created_at: IsoDateTime | None = None
    updated_at: IsoDateTime | None = None
    # v1.3 可选 Checkpoint 溯源字段（缺省 None 时 exclude_none=True 零 diff）
    runtime_key: str | None = None
    checkpoint_id: str | None = None
    checkpoint_sha: str | None = None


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
    metadata: dict[str, Any] = Field(default_factory=dict)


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

    @model_validator(mode="after")
    def _validate_action_approved_consistency(self) -> HitlResolution:
        """校验 action 与 approved 语义一致性，阻止相互矛盾的 HITL 决议载荷。"""
        if self.action in ("cancel", "revise") and self.approved is True:
            raise ValueError(f"HITL 载荷矛盾：action='{self.action}' 时 approved 不能为 true。")
        if self.action == "confirm" and self.approved is False:
            raise ValueError("HITL 载荷矛盾：action='confirm' 时 approved 不能为 false。")
        return self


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


def _fill_if_empty_str(patch_val: Any, prev_val: Any, default: Any = None) -> Any:
    """同终态重放专用的防覆写辅助：已有非空历史值则冻结，为空时允许补填。"""
    if prev_val is not None and prev_val != "":
        return prev_val
    if patch_val is not _MISSING and patch_val is not None:
        if isinstance(patch_val, str):
            if patch_val != "":
                return patch_val
        else:
            return patch_val
    return prev_val if prev_val is not None else default


def _validate_progress_pct(raw_pct: Any) -> int:
    """校验 progressPct 为 0~100 之间的严格整数，非法时抛 ProtocolValidationError。"""
    if isinstance(raw_pct, bool) or not isinstance(raw_pct, int) or raw_pct < 0 or raw_pct > 100:
        raise ProtocolValidationError(
            "INVALID_JSON_PAYLOAD",
            f"progressPct 必须为 0~100 之间的整数，收到: {raw_pct!r}",
        )
    return raw_pct


def merge_task_record(prev: AsyncTaskRecord | None, patch: Mapping[str, Any] | BaseModel) -> AsyncTaskRecord:
    """增量合并异步任务状态帧，实施终态异态冻结与同终态防倒退保护。

    参数:
        prev: 先前的异步任务账本记录，首次创建时传入 `None`。
        patch: 新到达的增量补丁字典或 Pydantic 模型。

    返回:
        合并并校验通过的新 `AsyncTaskRecord` 实例。

    异常:
        ProtocolValidationError: 缺少 `taskUid`、非法 `status`/`progressPct` 或模型校验失败时抛出。
    """
    raw = (
        patch.model_dump(mode="python", by_alias=True, exclude_none=True)
        if isinstance(patch, BaseModel)
        else dict(patch)
    )
    raw_task_uid = _pick_patch_key(raw, "taskUid", "task_uid")
    if raw_task_uid is not _MISSING and raw_task_uid is not None and not isinstance(raw_task_uid, str):
        raise ProtocolValidationError(
            "INVALID_JSON_PAYLOAD",
            f"merge_task_record 的 taskUid 必须为字符串，收到: {type(raw_task_uid).__name__}",
        )
    task_uid = _pick_non_empty_str(raw_task_uid, prev.task_uid if prev else "", "")
    if not isinstance(task_uid, str) or not task_uid:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "merge_task_record 需要非空 task_uid / taskUid")

    raw_status = raw.get("status")
    incoming_status = (
        normalize_task_status(raw_status) if raw_status is not None else (prev.status if prev else "queued")
    )

    is_prev_terminal = prev is not None and prev.status in TERMINAL_TASK_STATUSES
    # 异态终态单调保护：已进入终态后，任何异态一律冻结保留原终态及全部元数据
    late_active_ignored = prev is not None and is_prev_terminal and incoming_status != prev.status
    # 同终态重放防倒退保护：允许补填空缺字段与缺键，但禁止回退进度与覆写已定稿值
    same_terminal_replay = prev is not None and is_prev_terminal and incoming_status == prev.status

    if late_active_ignored:
        assert prev is not None
        final_status: Any = prev.status
    else:
        final_status = incoming_status

    raw_pct = _pick_patch_key(raw, "progressPct", "progress_pct")
    if late_active_ignored:
        assert prev is not None
        pct = 100 if final_status == "succeeded" else prev.progress_pct
    elif same_terminal_replay:
        assert prev is not None
        if raw_pct is not _MISSING and raw_pct is not None:
            valid_pct = _validate_progress_pct(raw_pct)
            pct = 100 if final_status == "succeeded" else max(prev.progress_pct, valid_pct)
        else:
            pct = 100 if final_status == "succeeded" else prev.progress_pct
    else:
        if raw_pct is _MISSING or raw_pct is None:
            if final_status == "succeeded":
                pct = 100
            elif prev is not None:
                pct = prev.progress_pct
            else:
                pct = 0
        else:
            pct = _validate_progress_pct(raw_pct)

    merged_summary: dict[str, Any] = dict(prev.summary_payload) if prev else {}
    if not late_active_ignored:
        raw_summary = _pick_patch_key(raw, "summaryPayload", "summary_payload")
        if isinstance(raw_summary, Mapping):
            if same_terminal_replay:
                for k, v in raw_summary.items():
                    if k not in merged_summary:
                        merged_summary[k] = v
            else:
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
    raw_runtime_key = _pick_patch_key(raw, "runtimeKey", "runtime_key")
    raw_checkpoint_id = _pick_patch_key(raw, "checkpointId", "checkpoint_id")
    raw_checkpoint_sha = _pick_patch_key(raw, "checkpointSha", "checkpoint_sha")

    if late_active_ignored:
        assert prev is not None
        merged: dict[str, Any] = {
            "task_uid": task_uid,
            "task_type": prev.task_type,
            "title": prev.title,
            "status": final_status,
            "stage": prev.stage,
            "progress_pct": pct,
            "conversation_uid": prev.conversation_uid,
            "owner_id": prev.owner_id,
            "worker_id": prev.worker_id,
            "artifact": prev.artifact,
            "summary_payload": merged_summary,
            "error_message": prev.error_message,
            "created_at": prev.created_at,
            "updated_at": prev.updated_at,
            "runtime_key": prev.runtime_key,
            "checkpoint_id": prev.checkpoint_id,
            "checkpoint_sha": prev.checkpoint_sha,
        }
    elif same_terminal_replay:
        assert prev is not None
        merged = {
            "task_uid": task_uid,
            "task_type": _fill_if_empty_str(raw_task_type, prev.task_type, "async_job"),
            "title": _fill_if_empty_str(raw_title, prev.title, task_uid),
            "status": final_status,
            "stage": _fill_if_empty_str(raw_stage, prev.stage, None),
            "progress_pct": pct,
            "conversation_uid": _fill_if_empty_str(raw_conv_uid, prev.conversation_uid, None),
            "owner_id": _fill_if_empty_str(raw_owner_id, prev.owner_id, None),
            "worker_id": _fill_if_empty_str(raw_worker_id, prev.worker_id, None),
            "artifact": (
                prev.artifact
                if prev.artifact is not None
                else (raw_artifact if raw_artifact is not _MISSING and raw_artifact is not None else None)
            ),
            "summary_payload": merged_summary,
            "error_message": _fill_if_empty_str(raw_err, prev.error_message, None),
            "created_at": _fill_if_empty_str(raw_created_at, prev.created_at, None),
            "updated_at": _fill_if_empty_str(raw_updated_at, prev.updated_at, None),
            "runtime_key": _fill_if_empty_str(raw_runtime_key, prev.runtime_key, None),
            "checkpoint_id": _fill_if_empty_str(raw_checkpoint_id, prev.checkpoint_id, None),
            "checkpoint_sha": _fill_if_empty_str(raw_checkpoint_sha, prev.checkpoint_sha, None),
        }
    else:
        merged = {
            "task_uid": task_uid,
            "task_type": _pick_non_empty_str(raw_task_type, prev.task_type if prev else None, "async_job"),
            "title": _pick_non_empty_str(raw_title, prev.title if prev else None, task_uid),
            "status": final_status,
            "stage": (
                raw_stage if raw_stage is not _MISSING and raw_stage is not None else (prev.stage if prev else None)
            ),
            "progress_pct": pct,
            "conversation_uid": _pick_non_empty_str(raw_conv_uid, prev.conversation_uid if prev else None, None),
            "owner_id": _pick_non_empty_str(raw_owner_id, prev.owner_id if prev else None, None),
            "worker_id": _pick_non_empty_str(raw_worker_id, prev.worker_id if prev else None, None),
            "artifact": (
                raw_artifact
                if raw_artifact is not _MISSING and raw_artifact is not None
                else (prev.artifact if prev else None)
            ),
            "summary_payload": merged_summary,
            "error_message": (
                raw_err if raw_err is not _MISSING and raw_err is not None else (prev.error_message if prev else None)
            ),
            "created_at": _pick_non_empty_str(raw_created_at, prev.created_at if prev else None, None),
            "updated_at": _pick_non_empty_str(raw_updated_at, prev.updated_at if prev else None, None),
            # 溯源三字段遵循 Pin-on-Ingress 防覆写语义：已有非空值则冻结，仅补填空缺
            "runtime_key": _fill_if_empty_str(raw_runtime_key, prev.runtime_key if prev else None, None),
            "checkpoint_id": _fill_if_empty_str(raw_checkpoint_id, prev.checkpoint_id if prev else None, None),
            "checkpoint_sha": _fill_if_empty_str(raw_checkpoint_sha, prev.checkpoint_sha if prev else None, None),
        }

    try:
        return AsyncTaskRecord.model_validate(merged)
    except ValidationError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"AsyncTaskRecord 校验失败: {exc}") from exc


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
    # v1.3 可选 Checkpoint 溯源字段（缺省 None 时 exclude_none=True 零 diff）
    runtime_key: str | None = None
    checkpoint_id: str | None = None
    checkpoint_sha: str | None = None
