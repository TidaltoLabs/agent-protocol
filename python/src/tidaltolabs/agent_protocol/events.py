"""SSE v1 事件帧模型、白名单校验及序列化/反序列化工具。"""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, StrictInt, ValidationError, model_validator

from tidaltolabs.agent_protocol._wire import (
    _assert_json_finite,
    _dumps_wire_json,
    _format_iso_datetime,
    _json_default,
    _reject_json_constant,
    _reject_wire_snake_case,
    _validate_wire_nested_camel,
)
from tidaltolabs.agent_protocol.errors import ProtocolValidationError
from tidaltolabs.agent_protocol.event_payloads import (
    _PAYLOAD_MODELS,
    ALLOWED_EVENTS,
    FINISH_REASONS,
    AsyncTaskCreatedPayload,
    AsyncTaskUpdatedPayload,
    ChartArtifactPayload,
    ContentDeltaPayload,
    ContentResetPayload,
    ContextCompactedPayload,
    CustomArtifactPayload,
    DonePayload,
    ErrorPayload,
    EvidenceMetaPayload,
    EvidenceTablePayload,
    FinishReason,
    HitlRequestEventPayload,
    PhaseChangedPayload,
    RunStartedPayload,
    SseEventPayload,
    SseEventType,
    SsePayloadBase,
    StepEndPayload,
    StepRetryPayload,
    StepStartPayload,
    SubagentStepPayload,
    ThinkingDeltaPayload,
)

__all__ = [
    "ALLOWED_EVENTS",
    "FINISH_REASONS",
    "AsyncTaskCreatedPayload",
    "AsyncTaskUpdatedPayload",
    "ChartArtifactPayload",
    "ContentDeltaPayload",
    "ContentResetPayload",
    "ContextCompactedPayload",
    "CustomArtifactPayload",
    "DonePayload",
    "ErrorPayload",
    "EvidenceMetaPayload",
    "EvidenceTablePayload",
    "FinishReason",
    "HitlRequestEventPayload",
    "PhaseChangedPayload",
    "RunStartedPayload",
    "SseEventFrame",
    "SseEventPayload",
    "SseEventType",
    "SsePayloadBase",
    "StepEndPayload",
    "StepRetryPayload",
    "StepStartPayload",
    "SubagentStepPayload",
    "ThinkingDeltaPayload",
    "_PAYLOAD_MODELS",
    "_format_iso_datetime",
    "_json_default",
    "build_sse_frame",
    "format_sse_frame",
    "parse_sse_frame",
]


def _coerce_and_validate_payload(
    event_name: str,
    payload: Mapping[str, Any] | BaseModel,
    *,
    seq_override: int | None = None,
) -> tuple[int, SsePayloadBase]:
    """统一执行事件白名单、snake_case 拦截、有限 JSON 校验与模型验证。

    参数:
        event_name: SSE v1 事件名称。
        payload: 原始 camelCase 映射字典或强类型 Pydantic 模型实例。
        seq_override: 若提供则强制校验并覆盖负载中的 `seq`（供 `build_sse_frame` 使用）。

    返回:
        `(seq, validated_payload)` 二元组。

    异常:
        ProtocolValidationError: 事件非法、缺少正整数 seq 或负载校验失败时抛出。
    """
    if event_name not in ALLOWED_EVENTS:
        raise ProtocolValidationError("UNKNOWN_EVENT_TYPE", f"未登记的 SSE 事件类型: {event_name!r}")

    model_cls = _PAYLOAD_MODELS[event_name]
    if isinstance(payload, BaseModel):
        # 阻断跨事件 SsePayloadBase 实例借 extra="allow" 混入未知字段污染目标事件线缆帧
        if isinstance(payload, SsePayloadBase) and not isinstance(payload, model_cls):
            raise ProtocolValidationError(
                "INVALID_JSON_PAYLOAD",
                f"事件 {event_name!r} 需要 {model_cls.__name__} 负载，实际收到 {type(payload).__name__}",
            )
        raw_dict = payload.model_dump(mode="python", by_alias=True, exclude_none=True)
        if not isinstance(payload, model_cls):
            # 外部自定义 BaseModel 仍须接受线缆级键名校验，杜绝 snake_case 扩展键绕过
            _reject_wire_snake_case(raw_dict, model_cls, event_name)
            _validate_wire_nested_camel(event_name, raw_dict)
    elif isinstance(payload, Mapping):
        raw_dict = dict(payload)
        _reject_wire_snake_case(raw_dict, model_cls, event_name)
        _validate_wire_nested_camel(event_name, raw_dict)
    else:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", "payload 必须为 Mapping 或 BaseModel")

    if seq_override is not None:
        if isinstance(seq_override, bool) or not isinstance(seq_override, int) or seq_override < 1:
            raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")
        raw_dict["seq"] = seq_override
        seq_val = seq_override
    else:
        raw_seq = raw_dict.get("seq")
        if isinstance(raw_seq, bool) or not isinstance(raw_seq, int) or raw_seq < 1:
            raise ProtocolValidationError("MISSING_SEQ", "SSE 负载缺少正整数 seq 字段")
        seq_val = raw_seq

    _assert_json_finite(raw_dict)

    try:
        validated = model_cls.model_validate(raw_dict)
    except ValidationError as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 事件负载校验失败: {exc}") from exc

    return seq_val, validated


class SseEventFrame(BaseModel):
    """解析并校验完成的强类型 SSE v1 事件帧。"""

    model_config = ConfigDict(extra="forbid")

    event: SseEventType
    seq: StrictInt = Field(ge=1)
    payload: SseEventPayload

    @model_validator(mode="before")
    @classmethod
    def _dispatch_payload_by_event(cls, data: Any) -> Any:
        """反序列化字典输入时按 `event` 精准派发 `_PAYLOAD_MODELS[event]`，并同步执行线缆级校验。"""
        if isinstance(data, Mapping):
            event_name = data.get("event")
            payload = data.get("payload")
            if isinstance(event_name, str) and event_name in _PAYLOAD_MODELS and isinstance(payload, Mapping):
                model_cls = _PAYLOAD_MODELS[event_name]
                _assert_json_finite(payload)
                _reject_wire_snake_case(payload, model_cls, event_name)
                _validate_wire_nested_camel(event_name, payload)
                parsed_payload = model_cls.model_validate(payload)
                next_data = dict(data)
                next_data["payload"] = parsed_payload
                return next_data
        return data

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
    seq_val, validated = _coerce_and_validate_payload(event_name, payload, seq_override=seq)
    return SseEventFrame(
        event=event_name,  # type: ignore[arg-type]
        seq=seq_val,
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
    seq_val, validated = _coerce_and_validate_payload(event_name, payload)
    dumped = validated.model_dump(mode="python", by_alias=True, exclude_none=True)
    return f"id: {seq_val}\nevent: {event_name}\ndata: {_dumps_wire_json(dumped)}\n\n"
