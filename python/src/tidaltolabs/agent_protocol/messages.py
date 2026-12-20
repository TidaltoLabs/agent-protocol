"""Canonical 消息块与统一消息模型，支撑跨供应商无损上下文切换。"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StrictBool
from pydantic.alias_generators import to_camel

from tidaltolabs.agent_protocol._schema import load_protocol_schema

MessageRole = Literal["system", "user", "assistant", "tool"]

ToolResultKind = Literal[
    "executed",
    "hitl_waiting",
    "hitl_sibling_skipped",
    "cancelled",
    "aborted",
    "pairing_repaired",
]
TOOL_RESULT_KINDS: tuple[ToolResultKind, ...] = (
    "executed",
    "hitl_waiting",
    "hitl_sibling_skipped",
    "cancelled",
    "aborted",
    "pairing_repaired",
)

_ISO_DATETIME_RE = re.compile(load_protocol_schema()["x-isoDateTimePattern"])


def _validate_iso_datetime(value: Any) -> Any:
    """严格校验 ISO-8601 日期时间输入，拒收数字时间戳与非正则字符串。

    参数:
        value: 待校验的原始输入（接受 Python `datetime` 实例或符合 Schema 正则的字符串）。

    返回:
        原样返回合法的 `datetime` 或匹配正则的字符串，由 Pydantic 继续校验真实公历日期合法性。

    异常:
        ValueError: 输入为 `int`/`float`/`bool`、纯数字串或其他不符合格式的值时抛出。
    """
    if isinstance(value, datetime):
        return value
    if isinstance(value, bool) or not isinstance(value, str):
        raise ValueError(f"IsoDateTime 必须为 ISO-8601 字符串或 datetime 实例，收到: {type(value).__name__}")
    if "\n" in value or "\r" in value or _ISO_DATETIME_RE.fullmatch(value) is None:
        raise ValueError(f"IsoDateTime 格式非法，必须符合 ISO-8601 规范: {value!r}")
    return value


IsoDateTime = Annotated[datetime, BeforeValidator(_validate_iso_datetime)]


class ProtocolModel(BaseModel):
    """协议模型基类：内部使用 snake_case，对外 JSON 统一序列化为 camelCase，实时帧严禁未知字段。"""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )


class PersistedProtocolModel(BaseModel):
    """持久化反序列化模型基类：保留 camelCase 互转，允许忽略未来版本新增字段以保障灰度回滚。"""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="ignore",
    )


class TextBlock(PersistedProtocolModel):
    """纯文本内容块。"""

    type: Literal["text"] = "text"
    text: str


class ThinkingBlock(PersistedProtocolModel):
    """模型深度思考过程内容块。"""

    type: Literal["thinking"] = "thinking"
    thinking: str
    signature: str | None = None


class ToolCallBlock(PersistedProtocolModel):
    """模型发起的工具调用请求块。"""

    type: Literal["tool_call"] = "tool_call"
    call_id: str
    name: str
    arguments: dict[str, Any] = Field(default_factory=dict)
    signature: str | None = None


class ToolResultBlock(PersistedProtocolModel):
    """工具执行返回结果块。"""

    type: Literal["tool_result"] = "tool_result"
    call_id: str
    name: str
    content: str
    is_error: StrictBool = False
    result_kind: ToolResultKind | None = None


class ImageBlock(PersistedProtocolModel):
    """多模态图片内容块（支持 URL 或 Base64 数据）。"""

    type: Literal["image"] = "image"
    url: str | None = None
    base64: str | None = None
    mime_type: str = "image/png"


class ArtifactRefBlock(PersistedProtocolModel):
    """会话内异步产出交付卡片引用块。"""

    type: Literal["artifact_ref"] = "artifact_ref"
    task_uid: str
    task_type: str
    title: str
    status: str


ContentBlock = Annotated[
    TextBlock | ThinkingBlock | ToolCallBlock | ToolResultBlock | ImageBlock | ArtifactRefBlock,
    Field(discriminator="type"),
]


class CanonicalMessage(PersistedProtocolModel):
    """跨模型、跨轮次统一消息载体。"""

    id: str | None = None
    role: MessageRole
    blocks: list[ContentBlock] = Field(default_factory=list)
    created_at: IsoDateTime | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    def plain_text(self) -> str:
        """提取消息内所有 TextBlock 的拼接纯文本。"""
        return "".join(block.text for block in self.blocks if isinstance(block, TextBlock))
