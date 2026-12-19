"""SSE v1 事件帧模型、白名单校验及序列化/反序列化工具。"""

from __future__ import annotations

import json
import math
from collections.abc import Mapping
from datetime import datetime
from typing import Any, Literal, NoReturn, cast

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, ValidationError, model_validator
from pydantic.alias_generators import to_camel

from tidaltolabs.agent_protocol._schema import load_protocol_schema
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

FinishReason = Literal[
    "stop",
    "max_steps",
    "cancelled",
    "hitl_paused",
    "refused",
    "disambiguation_required",
    "circuit_breaker",
]

_DEFS: dict[str, Any] = load_protocol_schema()["$defs"]

ALLOWED_EVENTS: frozenset[str] = frozenset(cast(list[str], _DEFS["SseEventType"]["enum"]))
FINISH_REASONS: tuple[FinishReason, ...] = tuple(cast(list[FinishReason], _DEFS["FinishReason"]["enum"]))


def _reject_json_constant(constant: str) -> NoReturn:
    """拒绝 JSON 中的非标准数值常量（NaN / Infinity / -Infinity）。"""
    raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 负载禁止非有限数值常量: {constant}")


def _format_iso_datetime(value: datetime) -> str:
    """将 Python datetime 格式化为与 TypeScript 字节级等价的 ISO-8601 字符串。

    微秒部分去除尾随零；零时区偏移（`+00:00` / `-00:00`）统一输出为 `Z`。
    """
    iso = value.isoformat()
    if value.microsecond:
        head, tail = iso.split(".", 1)
        frac_end = 0
        while frac_end < len(tail) and tail[frac_end].isdigit():
            frac_end += 1
        frac = tail[:frac_end].rstrip("0")
        rest = tail[frac_end:]
        iso = f"{head}.{frac}{rest}" if frac else f"{head}{rest}"
    if iso.endswith("+00:00") or iso.endswith("-00:00"):
        iso = f"{iso[:-6]}Z"
    return iso


def _json_default(value: Any) -> Any:
    """线缆 JSON 序列化默认转换器：`datetime` 规范为 RFC 3339 / `Z`，其余回退 `str`。"""
    if isinstance(value, datetime):
        return _format_iso_datetime(value)
    return str(value)


def _assert_json_finite(value: Any, path: str = "$", _seen: set[int] | None = None) -> None:
    """递归校验 JSON 载荷不含 `NaN`、`Infinity`、`-Infinity` 与循环引用。

    参数:
        value: 待校验的任意 Python 对象。
        path: 当前 JSONPath，用于生成清晰报错信息。
        _seen: 当前递归栈中活跃容器的 `id()` 集合（回溯时移除，允许无环共享引用）。

    异常:
        ProtocolValidationError: 检测到非有限浮点或循环引用时抛出 `INVALID_JSON_PAYLOAD`。
    """
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"{path} 包含非有限浮点数: {value!r}")
        return
    if isinstance(value, Mapping):
        seen = _seen if _seen is not None else set()
        obj_id = id(value)
        if obj_id in seen:
            raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"{path} 存在循环引用")
        seen.add(obj_id)
        try:
            for key, item in value.items():
                if isinstance(key, float) and not math.isfinite(key):
                    raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"{path} 字典键包含非有限浮点数: {key!r}")
                _assert_json_finite(item, f"{path}.{key}", seen)
        finally:
            seen.remove(obj_id)
        return
    if isinstance(value, (list, tuple)):
        seen = _seen if _seen is not None else set()
        obj_id = id(value)
        if obj_id in seen:
            raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"{path} 存在循环引用")
        seen.add(obj_id)
        try:
            for idx, item in enumerate(value):
                _assert_json_finite(item, f"{path}[{idx}]", seen)
        finally:
            seen.remove(obj_id)


def _dumps_wire_json(data: Mapping[str, Any]) -> str:
    """以严格有限数值与统一时间格式将载荷字典序列化为线缆 JSON 字符串。"""
    _assert_json_finite(data)
    try:
        return json.dumps(data, ensure_ascii=False, allow_nan=False, default=_json_default)
    except (ValueError, TypeError, RecursionError) as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 载荷 JSON 序列化失败: {exc}") from exc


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


def _validate_wire_nested_camel(event_name: str, parsed: Mapping[str, Any]) -> None:
    """递归校验常见嵌套协议子模型严格使用 camelCase 键名。"""
    if event_name == "hitl_request":
        options = parsed.get("options")
        if isinstance(options, list):
            for idx, opt in enumerate(options):
                if isinstance(opt, Mapping):
                    _reject_wire_snake_case(opt, HitlOption, f"hitl_request.options[{idx}]")
        fields = parsed.get("fields")
        if isinstance(fields, list):
            for idx, fld in enumerate(fields):
                if isinstance(fld, Mapping):
                    _reject_wire_snake_case(fld, HitlFormField, f"hitl_request.fields[{idx}]")
                    sub_opts = fld.get("options")
                    if isinstance(sub_opts, list):
                        for oidx, opt in enumerate(sub_opts):
                            if isinstance(opt, Mapping):
                                _reject_wire_snake_case(
                                    opt, HitlOption, f"hitl_request.fields[{idx}].options[{oidx}]"
                                )
    elif event_name == "async_task_updated":
        artifact = parsed.get("artifact")
        if isinstance(artifact, Mapping):
            _reject_wire_snake_case(artifact, ArtifactRef, "async_task_updated.artifact")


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
    """结构化明细表格证据负载（单帧单表，业务域标识统一放入 metadata）。"""

    table_id: str = Field(min_length=1)
    title: str
    columns: list[str]
    rows: list[dict[str, Any] | list[Any]]
    total_rows: StrictInt = Field(ge=0)
    truncated: StrictBool = False
    masked_columns: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class EvidenceMetaPayload(SsePayloadBase):
    """通用引用来源与结构化元数据证据负载（数据源审计信息统一放入 metadata）。"""

    citations: list[dict[str, Any]] = Field(default_factory=list)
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

    finish_reason: FinishReason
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
        dumped = self.payload.model_dump(mode="python", by_alias=True, exclude_none=True)
        dumped["seq"] = self.seq
        return f"id: {self.seq}\nevent: {self.event}\ndata: {_dumps_wire_json(dumped)}\n\n"


def build_sse_frame(seq: int, event_name: str, payload: Mapping[str, Any] | BaseModel) -> SseEventFrame:
    """零 JSON 往返直接从字典或模型构建强类型 SSE v1 事件帧。"""
    if event_name not in ALLOWED_EVENTS:
        raise ProtocolValidationError("UNKNOWN_EVENT_TYPE", f"未登记的 SSE 事件类型: {event_name!r}")
    if isinstance(seq, bool) or not isinstance(seq, int) or seq < 1:
        raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")

    model_cls = _PAYLOAD_MODELS[event_name]
    if isinstance(payload, BaseModel):
        raw_dict = payload.model_dump(mode="python", by_alias=True, exclude_none=True)
    elif isinstance(payload, Mapping):
        raw_dict = dict(payload)
        _reject_wire_snake_case(raw_dict, model_cls, event_name)
        _validate_wire_nested_camel(event_name, raw_dict)
    else:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为 Mapping 或 BaseModel")
    raw_dict["seq"] = seq
    _assert_json_finite(raw_dict)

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
    """按 WHATWG §9.2.6 严格解析标准 SSE v1 文本帧并返回强类型 SseEventFrame。

    校验顺序：`event` -> `data` JSON（拒收 NaN/Inf）-> `seq` 正整数 -> `id:` 与 `seq` 一致
    -> 禁收 `snake_case` -> Pydantic 强类型校验。
    """
    if not raw or not isinstance(raw, str):
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧内容为空")

    # 剥离可选前导 BOM，并统一 CRLF / 独立 CR 为 LF
    cleaned_raw = raw[1:] if raw.startswith("\ufeff") else raw
    normalized_raw = cleaned_raw.replace("\r\n", "\n").replace("\r", "\n")

    event_name = ""
    last_event_id: str | None = None
    data_lines: list[str] = []

    for line in normalized_raw.split("\n"):
        if not line or line.startswith(":"):
            continue
        field, sep, value = line.partition(":")
        if not sep:
            value = ""
        elif value.startswith(" "):
            # WHATWG §9.2.6：仅剥离冒号后的单个 U+0020 空格，双空格必须保留以暴露非法 event 名
            value = value[1:]
        if field == "event":
            event_name = value
        elif field == "data":
            data_lines.append(value)
        elif field == "id" and "\x00" not in value:
            last_event_id = value

    if event_name not in ALLOWED_EVENTS:
        raise ProtocolValidationError("UNKNOWN_EVENT_TYPE", f"未登记的 SSE 事件类型: {event_name!r}")

    if not data_lines:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE 帧缺少 data 负载")

    raw_json = "\n".join(data_lines)
    try:
        parsed = json.loads(raw_json, parse_constant=_reject_json_constant)
    except json.JSONDecodeError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE data 非合法 JSON: {exc}") from exc

    if not isinstance(parsed, dict):
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "SSE data 负载必须为 JSON 对象")

    # 拦截 1e999 等在 json.loads 中不触发 parse_constant 却溢出为 inf 的数值
    _assert_json_finite(parsed)

    seq_val = parsed.get("seq")
    if isinstance(seq_val, bool) or not isinstance(seq_val, int) or seq_val < 1:
        raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")

    if last_event_id is not None and last_event_id != str(seq_val):
        raise ProtocolValidationError(
            "INVALID_JSON_PAYLOAD",
            f"SSE id 字段 ({last_event_id!r}) 与 payload.seq ({seq_val}) 不一致",
        )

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
        raw_dict = payload.model_dump(mode="python", by_alias=True, exclude_none=True)
    elif isinstance(payload, Mapping):
        raw_dict = dict(payload)
        _reject_wire_snake_case(raw_dict, model_cls, event_name)
        _validate_wire_nested_camel(event_name, raw_dict)
    else:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为 Mapping 或 BaseModel")

    _assert_json_finite(raw_dict)

    seq_val = raw_dict.get("seq")
    if isinstance(seq_val, bool) or not isinstance(seq_val, int) or seq_val < 1:
        raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")

    # 通过强类型模型二次校验，保证序列化输出满足契约，并统一抛 ProtocolValidationError
    try:
        validated = model_cls.model_validate(raw_dict)
    except ValidationError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 负载校验失败: {exc}") from exc
    dumped = validated.model_dump(mode="python", by_alias=True, exclude_none=True)
    return f"id: {seq_val}\nevent: {event_name}\ndata: {_dumps_wire_json(dumped)}\n\n"
