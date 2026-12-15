"""SSE v1 事件帧模型、白名单校验及序列化/反序列化工具。"""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, ValidationError, model_validator
from pydantic.alias_generators import to_camel

from tidaltolabs.agent_protocol.errors import ProtocolValidationError
from tidaltolabs.agent_protocol.phases import TurnPhase
from tidaltolabs.agent_protocol.tasks import (
    ArtifactRef,
    HitlFormField,
    HitlKind,
    HitlOption,
    TaskStatus,
)

SseEventType = Literal[
    "run_started",
    "thinking_delta",
    "content_delta",
    "content_reset",
    "context_compacted",
    "step_start",
    "step_retry",
    "step_end",
    "subagent_step",
    "chart",
    "custom_artifact",
    "evidence_table",
    "evidence_meta",
    "hitl_request",
    "async_task_created",
    "async_task_updated",
    "phase_changed",
    "done",
    "error",
]

ALLOWED_EVENTS: frozenset[str] = frozenset({
    "run_started",
    "thinking_delta",
    "content_delta",
    "content_reset",
    "context_compacted",
    "step_start",
    "step_retry",
    "step_end",
    "subagent_step",
    "chart",
    "custom_artifact",
    "evidence_table",
    "evidence_meta",
    "hitl_request",
    "async_task_created",
    "async_task_updated",
    "phase_changed",
    "done",
    "error",
})


class SsePayloadBase(BaseModel):
    """SSE 事件负载基类，强制包含单调正整数 seq，并允许向后兼容扩展字段。"""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="allow",
    )

    seq: StrictInt = Field(ge=1)


def _reject_wire_snake_case(data: Mapping[str, Any], model_cls: type[BaseModel], context: str) -> None:
    """校验 SSE 线缆 JSON 仅使用 camelCase 字段名，禁止出现 snake_case 别名。"""
    for fname, finfo in model_cls.model_fields.items():
        alias = finfo.alias
        if alias and alias != fname and fname in data:
            raise ProtocolValidationError(
                "INVALID_JSON_PAYLOAD",
                f"{context} 线缆负载禁止使用 snake_case 字段: {fname}（应使用 {alias}）",
            )


def _reject_conflicting_aliases(data: Mapping[str, Any], model_cls: type[BaseModel], context: str) -> None:
    """禁止在同一输入字典中同时传入同一协议字段的 snake_case 与 camelCase 键，防止 extra='allow' 泄露旧名。"""
    for fname, finfo in model_cls.model_fields.items():
        alias = finfo.alias
        if alias and alias != fname and fname in data and alias in data:
            raise ProtocolValidationError(
                "INVALID_JSON_PAYLOAD",
                f"{context} 负载存在冲突别名字段: {fname} 与 {alias} 不能同时出现",
            )


def _validate_wire_nested_camel(event_name: str, parsed: Mapping[str, Any], *, conflict_only: bool = False) -> None:
    """递归校验常见嵌套协议子模型遵守命名契约。"""
    checker = _reject_conflicting_aliases if conflict_only else _reject_wire_snake_case
    if event_name == "hitl_request":
        options = parsed.get("options")
        if isinstance(options, list):
            for idx, opt in enumerate(options):
                if isinstance(opt, Mapping):
                    checker(opt, HitlOption, f"hitl_request.options[{idx}]")
        fields = parsed.get("fields")
        if isinstance(fields, list):
            for idx, fld in enumerate(fields):
                if isinstance(fld, Mapping):
                    checker(fld, HitlFormField, f"hitl_request.fields[{idx}]")
                    sub_opts = fld.get("options")
                    if isinstance(sub_opts, list):
                        for oidx, opt in enumerate(sub_opts):
                            if isinstance(opt, Mapping):
                                checker(opt, HitlOption, f"hitl_request.fields[{idx}].options[{oidx}]")
    elif event_name == "async_task_updated":
        artifact = parsed.get("artifact")
        if isinstance(artifact, Mapping):
            checker(artifact, ArtifactRef, "async_task_updated.artifact")


class RunStartedPayload(SsePayloadBase):
    """运行开始事件负载。"""

    run_id: str = Field(min_length=1)
    conversation_uid: str = Field(min_length=1)
    mode: str = Field(min_length=1)
    resumed_from_seq: StrictInt | None = Field(default=None, ge=0)


class ThinkingDeltaPayload(SsePayloadBase):
    """深度思考增量流负载。"""

    delta: str
    # 事件级透传元信息，TurnSnapshot 不单独按步骤持久化
    step_id: str | None = None
    elapsed_ms: StrictInt | None = Field(default=None, ge=0)
    done: StrictBool = False


class ContentDeltaPayload(SsePayloadBase):
    """回答正文增量流负载。"""

    delta: str


class ContentResetPayload(SsePayloadBase):
    """正文流式缓冲重置负载（用于出口改写或独白回滚时清空前端已累积增量）。"""

    reason: str | None = None


class ContextCompactedPayload(SsePayloadBase):
    """长对话上下文微压缩结果通知负载。"""

    before_tokens: StrictInt = Field(ge=0)
    after_tokens: StrictInt = Field(ge=0)
    kept_messages: StrictInt = Field(default=0, ge=0)


class StepStartPayload(SsePayloadBase):
    """工具调用或前置阶段开始负载。"""

    step_id: str = Field(min_length=1)
    tool_name: str = Field(min_length=1)
    title: str = Field(min_length=1)
    stage: str | None = None
    step_index: StrictInt | None = Field(default=None, ge=0)
    phase: str | None = None
    category: str | None = None
    tool_call_id: str | None = None
    args_summary: dict[str, Any] | None = None
    parent_step_id: str | None = None
    subagent_id: str | None = None
    subagent_title: str | None = None
    hidden: StrictBool = False
    is_meta: StrictBool = False


class StepRetryPayload(SsePayloadBase):
    """步骤或规则护栏自愈重试通知负载。"""

    step_id: str = Field(min_length=1)
    attempt: StrictInt = Field(ge=1)
    max_attempts: StrictInt = Field(ge=1)
    reason_code: str = Field(min_length=1)
    reason_text: str = ""
    fix_hint: str = ""


class StepEndPayload(SsePayloadBase):
    """工具调用或前置阶段结束负载。"""

    step_id: str = Field(min_length=1)
    status: Literal["ok", "error", "cached", "blocked", "warn"]
    latency_ms: StrictInt = Field(ge=0)
    summary: str | None = None
    error_code: str | None = None
    ok: StrictBool | None = None
    tool_call_id: str | None = None
    result_summary: dict[str, Any] | None = None
    masked: StrictBool = False
    parent_step_id: str | None = None
    subagent_id: str | None = None
    subagent_title: str | None = None


class SubagentStepPayload(SsePayloadBase):
    """深度=1 子代理嵌套步骤透传负载（与主循环步骤同构支持 stepIndex/phase/category/resultSummary）。"""

    parent_step_id: str = Field(min_length=1)
    subagent_id: str = Field(min_length=1)
    subagent_title: str = Field(min_length=1)
    step_id: str = Field(min_length=1)
    status: Literal["running", "ok", "error", "cached", "blocked", "warn"]
    title: str = Field(min_length=1)
    step_index: StrictInt | None = Field(default=None, ge=0)
    phase: str | None = None
    category: str | None = None
    summary: str | None = None
    tool_name: str | None = Field(default=None, min_length=1)
    latency_ms: StrictInt | None = Field(default=None, ge=0)
    ok: StrictBool | None = None
    error_code: str | None = None
    args_summary: dict[str, Any] | None = None
    result_summary: dict[str, Any] | None = None


class ChartArtifactPayload(SsePayloadBase):
    """可视化图表或结构图证据负载。"""

    chart_id: str = Field(min_length=1)
    chart_type: str = Field(min_length=1)
    title: str
    option: dict[str, Any] = Field(default_factory=dict)
    diagram_code: str | None = None


class CustomArtifactPayload(SsePayloadBase):
    """开放自定义交付物负载（Canvas、Code Diff、导图或结构化表单预览，支持 replace/merge/append）。"""

    artifact_id: str = Field(min_length=1)
    artifact_type: str = Field(min_length=1)
    title: str = ""
    mode: Literal["replace", "merge", "append"] = "replace"
    data: dict[str, Any] = Field(default_factory=dict)
    schema_version: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class EvidenceTablePayload(SsePayloadBase):
    """结构化明细表格证据负载（单帧单表，统一使用 scopeCode/scopeName 通用域标识）。"""

    table_id: str = Field(min_length=1)
    title: str
    columns: list[str]
    rows: list[dict[str, Any] | list[Any]]
    total_rows: StrictInt = Field(ge=0)
    truncated: StrictBool = False
    export_ticket: str | None = None
    scope_code: str | None = None
    scope_name: str | None = None
    masked_columns: list[str] = Field(default_factory=list)


class EvidenceMetaPayload(SsePayloadBase):
    """引用来源、SQL 溯源等通用结构化元数据证据负载。"""

    citations: list[dict[str, Any]] = Field(default_factory=list)
    sql_trace: dict[str, Any] | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class HitlRequestEventPayload(SsePayloadBase):
    """人机协同暂停卡事件负载（支持单选消歧、多选、结构化动态表单与自定义输入出口）。"""

    request_id: str = Field(min_length=1)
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


class AsyncTaskCreatedPayload(SsePayloadBase):
    """异步后台任务创建事件负载。"""

    task_uid: str = Field(min_length=1)
    task_type: str = Field(min_length=1)
    title: str
    status: TaskStatus
    summary_payload: dict[str, Any] = Field(default_factory=dict)


class AsyncTaskUpdatedPayload(SsePayloadBase):
    """异步后台任务进度或终态更新负载。"""

    task_uid: str = Field(min_length=1)
    status: TaskStatus
    stage: str | None = None
    progress_pct: StrictInt | None = Field(default=None, ge=0, le=100)
    artifact: ArtifactRef | None = None
    error_message: str | None = None


class PhaseChangedPayload(SsePayloadBase):
    """第 19 类事件：水平触发状态机实时阶段跃迁事件负载。"""

    from_phase: TurnPhase
    to_phase: TurnPhase
    step: StrictInt = Field(default=0, ge=0)
    reason: str = ""
    is_subagent: StrictBool = False
    subagent_id: str | None = None
    timestamp_ms: StrictInt | None = Field(default=None, ge=0)
    metadata: dict[str, Any] = Field(default_factory=dict)


class DonePayload(SsePayloadBase):
    """回合结束终态负载。"""

    finish_reason: Literal[
        "stop",
        "max_steps",
        "cancelled",
        "hitl_paused",
        "refused",
        "disambiguation_required",
        "circuit_breaker",
    ]
    reason_detail: str | None = None
    usage: dict[str, Any] = Field(default_factory=dict)
    telemetry: dict[str, Any] | None = None
    total_ms: StrictInt | None = Field(default=None, ge=0)
    total_steps: StrictInt | None = Field(default=None, ge=0)
    # 事件级透传审计主键元信息，TurnSnapshot 不单独持久化
    audit_id: StrictInt | None = Field(default=None, ge=0)


class ErrorPayload(SsePayloadBase):
    """回合异常终态负载。"""

    error_code: str = Field(min_length=1)
    message: str
    retryable: StrictBool = False


SseEventPayload = (
    RunStartedPayload
    | ThinkingDeltaPayload
    | ContentDeltaPayload
    | ContentResetPayload
    | ContextCompactedPayload
    | StepStartPayload
    | StepRetryPayload
    | StepEndPayload
    | SubagentStepPayload
    | ChartArtifactPayload
    | CustomArtifactPayload
    | EvidenceTablePayload
    | EvidenceMetaPayload
    | HitlRequestEventPayload
    | AsyncTaskCreatedPayload
    | AsyncTaskUpdatedPayload
    | PhaseChangedPayload
    | DonePayload
    | ErrorPayload
)

_PAYLOAD_MODELS: dict[str, type[SsePayloadBase]] = {
    "run_started": RunStartedPayload,
    "thinking_delta": ThinkingDeltaPayload,
    "content_delta": ContentDeltaPayload,
    "content_reset": ContentResetPayload,
    "context_compacted": ContextCompactedPayload,
    "step_start": StepStartPayload,
    "step_retry": StepRetryPayload,
    "step_end": StepEndPayload,
    "subagent_step": SubagentStepPayload,
    "chart": ChartArtifactPayload,
    "custom_artifact": CustomArtifactPayload,
    "evidence_table": EvidenceTablePayload,
    "evidence_meta": EvidenceMetaPayload,
    "hitl_request": HitlRequestEventPayload,
    "async_task_created": AsyncTaskCreatedPayload,
    "async_task_updated": AsyncTaskUpdatedPayload,
    "phase_changed": PhaseChangedPayload,
    "done": DonePayload,
    "error": ErrorPayload,
}


class SseEventFrame(BaseModel):
    """解析并校验完成的强类型 SSE v1 事件帧。"""

    model_config = ConfigDict(extra="forbid")

    event: SseEventType
    seq: StrictInt = Field(ge=1)
    payload: SseEventPayload

    @model_validator(mode="after")
    def _validate_event_payload_alignment(self) -> SseEventFrame:
        """强制校验 payload 运行时类型与 event 匹配，且 payload.seq 与帧 seq 一致。"""
        expected_cls = _PAYLOAD_MODELS[self.event]
        if not isinstance(self.payload, expected_cls):
            raise ValueError(
                f"事件 {self.event!r} 需要 {expected_cls.__name__} 负载，实际收到 {type(self.payload).__name__}"
            )
        if self.payload.seq != self.seq:
            raise ValueError(f"SseEventFrame.seq ({self.seq}) 与 payload.seq ({self.payload.seq}) 不一致")
        return self

    def to_sse(self) -> str:
        """零中间字符串往返直接输出标准 SSE v1 文本帧（附带 `id:`）。"""
        dumped = self.payload.model_dump(by_alias=True, exclude_none=True)
        dumped["seq"] = self.seq
        return f"id: {self.seq}\nevent: {self.event}\ndata: {json.dumps(dumped, ensure_ascii=False, default=str)}\n\n"


def build_sse_frame(seq: int, event_name: str, payload: Mapping[str, Any] | BaseModel) -> SseEventFrame:
    """零 JSON 往返直接从字典或模型构建强类型 SSE v1 事件帧。"""
    if event_name not in ALLOWED_EVENTS:
        raise ProtocolValidationError("UNKNOWN_EVENT_TYPE", f"未登记的 SSE 事件类型: {event_name!r}")
    if isinstance(seq, bool) or not isinstance(seq, int) or seq < 1:
        raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")

    model_cls = _PAYLOAD_MODELS[event_name]
    if isinstance(payload, BaseModel):
        raw_dict = payload.model_dump(by_alias=True, exclude_none=True)
    elif isinstance(payload, Mapping):
        raw_dict = dict(payload)
        _reject_conflicting_aliases(raw_dict, model_cls, event_name)
        _validate_wire_nested_camel(event_name, raw_dict, conflict_only=True)
    else:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为 Mapping 或 BaseModel")
    raw_dict["seq"] = seq

    try:
        validated = model_cls.model_validate(raw_dict)
    except ValidationError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 事件负载校验失败: {exc}") from exc

    return SseEventFrame(
        event=event_name,  # type: ignore[arg-type]
        seq=seq,
        payload=validated,  # type: ignore[arg-type]
    )


def parse_sse_frame(raw: str) -> SseEventFrame:
    """将标准 SSE v1 文本帧解析为强类型 SseEventFrame，不合法时抛出 ProtocolValidationError。"""
    if not raw or not isinstance(raw, str):
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧内容为空")

    event_name = ""
    data_lines: list[str] = []
    for line in raw.replace("\r\n", "\n").split("\n"):
        if line.startswith("event:"):
            event_name = line[6:].strip()
        elif line.startswith("data:"):
            data_lines.append(line[5:].lstrip())

    if event_name not in ALLOWED_EVENTS:
        raise ProtocolValidationError("UNKNOWN_EVENT_TYPE", f"未登记的 SSE 事件类型: {event_name!r}")

    if not data_lines:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧缺少 data 负载")

    raw_json = "\n".join(data_lines).strip()
    try:
        parsed = json.loads(raw_json)
    except json.JSONDecodeError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE data 非合法 JSON: {exc}") from exc

    if not isinstance(parsed, dict):
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE data 负载必须为 JSON 对象")

    seq_val = parsed.get("seq")
    if isinstance(seq_val, bool) or not isinstance(seq_val, int) or seq_val < 1:
        raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")

    model_cls = _PAYLOAD_MODELS[event_name]
    _reject_wire_snake_case(parsed, model_cls, event_name)
    _validate_wire_nested_camel(event_name, parsed)
    try:
        payload_obj = model_cls.model_validate(parsed)
    except ValidationError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 事件负载校验失败: {exc}") from exc

    return SseEventFrame(
        event=event_name,  # type: ignore[arg-type]
        seq=seq_val,
        payload=payload_obj,  # type: ignore[arg-type]
    )


def format_sse_frame(event_name: str, payload: Mapping[str, Any] | BaseModel) -> str:
    """将事件名与载荷序列化为标准 SSE v1 文本帧（自动附带 id: <seq>）。"""
    if event_name not in ALLOWED_EVENTS:
        raise ProtocolValidationError("UNKNOWN_EVENT_TYPE", f"未登记的 SSE 事件类型: {event_name!r}")

    model_cls = _PAYLOAD_MODELS[event_name]
    if isinstance(payload, BaseModel):
        raw_dict = payload.model_dump(by_alias=True, exclude_none=True)
    elif isinstance(payload, Mapping):
        raw_dict = dict(payload)
        _reject_conflicting_aliases(raw_dict, model_cls, event_name)
        _validate_wire_nested_camel(event_name, raw_dict, conflict_only=True)
    else:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为 Mapping 或 BaseModel")

    seq_val = raw_dict.get("seq")
    if isinstance(seq_val, bool) or not isinstance(seq_val, int) or seq_val < 1:
        raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")

    # 通过强类型模型二次校验，保证序列化输出满足契约，并统一抛 ProtocolValidationError
    try:
        validated = model_cls.model_validate(raw_dict)
    except ValidationError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 负载校验失败: {exc}") from exc
    dumped = validated.model_dump(by_alias=True, exclude_none=True)
    return f"id: {seq_val}\nevent: {event_name}\ndata: {json.dumps(dumped, ensure_ascii=False, default=str)}\n\n"
