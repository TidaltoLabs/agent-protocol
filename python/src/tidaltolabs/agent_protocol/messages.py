"""Canonical 消息块与统一消息模型，支撑跨供应商无损上下文切换。"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool
from pydantic.alias_generators import to_camel

MessageRole = Literal["system", "user", "assistant", "tool"]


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


class TextBlock(ProtocolModel):
    """纯文本内容块。"""

    type: Literal["text"] = "text"
    text: str


class ThinkingBlock(ProtocolModel):
    """模型深度思考过程内容块。"""

    type: Literal["thinking"] = "thinking"
    thinking: str
    signature: str | None = None


class ToolCallBlock(ProtocolModel):
    """模型发起的工具调用请求块。"""

    type: Literal["tool_call"] = "tool_call"
    call_id: str
    name: str
    arguments: dict[str, Any] = Field(default_factory=dict)


class ToolResultBlock(ProtocolModel):
    """工具执行返回结果块。"""

    type: Literal["tool_result"] = "tool_result"
    call_id: str
    name: str
    content: str
    is_error: StrictBool = False


class ImageBlock(ProtocolModel):
    """多模态图片内容块（支持 URL 或 Base64 数据）。"""

    type: Literal["image"] = "image"
    url: str | None = None
    base64: str | None = None
    mime_type: str = "image/png"


class ArtifactRefBlock(ProtocolModel):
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


class CanonicalMessage(ProtocolModel):
    """跨模型、跨轮次统一消息载体。"""

    id: str | None = None
    role: MessageRole
    blocks: list[ContentBlock] = Field(default_factory=list)
    created_at: datetime | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    def plain_text(self) -> str:
        """提取消息内所有 TextBlock 的拼接纯文本。"""
        return "".join(block.text for block in self.blocks if isinstance(block, TextBlock))
