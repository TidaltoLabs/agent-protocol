"""CanonicalMessage 与 ContentBlock 模型序列化测试。"""

from __future__ import annotations

from tidaltolabs.agent_protocol import (
    ArtifactRefBlock,
    CanonicalMessage,
    ImageBlock,
    TextBlock,
    ThinkingBlock,
    ToolCallBlock,
    ToolResultBlock,
)


def test_canonical_message_roundtrip_and_camel_case() -> None:
    """验证 6 种内容块的 camelCase JSON 序列化、反序列化与纯文本提取。"""
    msg = CanonicalMessage(
        id="m1",
        role="assistant",
        blocks=[
            ThinkingBlock(thinking="推理过程", signature="sig_1"),
            ToolCallBlock(call_id="call_1", name="query_data", arguments={"limit": 10}),
            ToolResultBlock(call_id="call_1", name="query_data", content="ok", is_error=False),
            ImageBlock(url="https://example.com/a.png", mime_type="image/png"),
            ArtifactRefBlock(task_uid="tsk_1", task_type="deep_report", title="专项报告", status="succeeded"),
            TextBlock(text="第一段"),
            TextBlock(text="第二段"),
        ],
    )
    assert msg.plain_text() == "第一段第二段"

    dumped = msg.model_dump(by_alias=True, exclude_none=True)
    assert dumped["blocks"][1]["callId"] == "call_1"
    assert dumped["blocks"][2]["isError"] is False
    assert dumped["blocks"][3]["mimeType"] == "image/png"
    assert dumped["blocks"][4]["taskUid"] == "tsk_1"

    restored = CanonicalMessage.model_validate(dumped)
    assert restored == msg
