"""SSE v1 事件帧解析与序列化单元测试。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from tidaltolabs.agent_protocol import (
    ALLOWED_EVENTS,
    ContentDeltaPayload,
    ProtocolValidationError,
    format_sse_frame,
    parse_sse_frame,
)


def test_parse_all_13_valid_events() -> None:
    """逐一验证 13 种标准 SSE v1 事件均可被正确解析与往返序列化。"""
    samples: list[tuple[str, dict[str, object]]] = [
        ("run_started", {"seq": 1, "runId": "r1", "conversationUid": "c1", "mode": "default"}),
        ("thinking_delta", {"seq": 2, "delta": "思考中..."}),
        ("content_delta", {"seq": 3, "delta": "正文片段"}),
        ("step_start", {"seq": 4, "stepId": "s1", "toolName": "search", "title": "检索"}),
        ("step_end", {"seq": 5, "stepId": "s1", "status": "ok", "latencyMs": 32}),
        (
            "subagent_step",
            {
                "seq": 6,
                "parentStepId": "s2",
                "subagentId": "sub_1",
                "subagentTitle": "子调研",
                "stepId": "ss1",
                "status": "ok",
                "title": "读取明细",
            },
        ),
        ("chart", {"seq": 7, "chartId": "ch_1", "chartType": "bar", "title": "柱图", "option": {}}),
        (
            "evidence_table",
            {"seq": 8, "tableId": "t1", "title": "明细", "columns": ["A"], "rows": [[1]], "totalRows": 1},
        ),
        (
            "hitl_request",
            {"seq": 9, "requestId": "h1", "kind": "approval", "prompt": "确认执行吗", "options": []},
        ),
        (
            "async_task_created",
            {"seq": 10, "taskUid": "tsk_1", "taskType": "deep_report", "title": "报告", "status": "queued"},
        ),
        ("async_task_updated", {"seq": 11, "taskUid": "tsk_1", "status": "running", "progressPct": 50}),
        ("done", {"seq": 12, "finishReason": "stop", "usage": {"totalTokens": 100}}),
        ("error", {"seq": 13, "errorCode": "LLM_TIMEOUT", "message": "超时", "retryable": True}),
    ]
    assert {name for name, _ in samples} == ALLOWED_EVENTS

    for name, payload in samples:
        raw = format_sse_frame(name, payload)
        frame = parse_sse_frame(raw)
        assert frame.event == name
        assert frame.seq == payload["seq"]


def test_format_with_model_instance() -> None:
    """支持直接传入 Pydantic BaseModel 序列化成标准 camelCase SSE 帧。"""
    raw = format_sse_frame("content_delta", ContentDeltaPayload(seq=9, delta="你好"))
    assert raw.startswith("id: 9\nevent: content_delta\n")
    frame = parse_sse_frame(raw)
    assert frame.seq == 9
    assert isinstance(frame.payload, ContentDeltaPayload)
    assert frame.payload.delta == "你好"


def test_invalid_frames_raise_expected_error_codes() -> None:
    """非法事件名、缺失 seq 与损坏 JSON 必须抛出规范错误码。"""
    with pytest.raises(ProtocolValidationError) as exc_info:
        parse_sse_frame('event: unknown_ev\ndata: {"seq": 1}\n\n')
    assert exc_info.value.error_code == "UNKNOWN_EVENT_TYPE"

    with pytest.raises(ProtocolValidationError) as exc_info2:
        parse_sse_frame('event: content_delta\ndata: {"delta": "x"}\n\n')
    assert exc_info2.value.error_code == "MISSING_SEQ"

    with pytest.raises(ProtocolValidationError) as exc_info3:
        parse_sse_frame("event: content_delta\ndata: {not-json\n\n")
    assert exc_info3.value.error_code == "INVALID_JSON_PAYLOAD"

    with pytest.raises(ProtocolValidationError) as exc_info4:
        parse_sse_frame("")
    assert exc_info4.value.error_code == "INVALID_JSON_PAYLOAD"


def test_golden_fixture_file_if_present() -> None:
    """如果处于 agent-kit 总仓内，同步验证根目录黄金夹具文件。"""
    fixture_path = Path(__file__).resolve().parents[4] / "fixtures/protocol-v1/sse-events.json"
    if not fixture_path.exists():
        pytest.skip("不在总仓目录中")
    cases = json.loads(fixture_path.read_text(encoding="utf-8"))["cases"]
    for case in cases:
        if case["expectValid"]:
            ev = parse_sse_frame(case["frame"])
            assert ev.event == case["expectedEvent"]
            assert ev.seq == case["expectedSeq"]
        else:
            with pytest.raises(ProtocolValidationError) as exc:
                parse_sse_frame(case["frame"])
            assert exc.value.error_code == case["expectedError"]
