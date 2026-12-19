"""SSE v1 事件帧解析与序列化单元测试。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from tidaltolabs.agent_protocol import (
    ALLOWED_EVENTS,
    ContentDeltaPayload,
    DonePayload,
    EvidenceTablePayload,
    ProtocolValidationError,
    StepStartPayload,
    build_sse_frame,
    format_sse_frame,
    parse_sse_frame,
)


def test_parse_all_19_valid_events() -> None:
    """逐一验证 19 种标准 SSE v1 事件均可被正确解析与往返序列化。"""
    samples: list[tuple[str, dict[str, object]]] = [
        ("run_started", {"seq": 1, "runId": "r1", "conversationUid": "c1", "mode": "default"}),
        ("thinking_delta", {"seq": 2, "delta": "思考中...", "elapsedMs": 120, "done": False}),
        ("content_delta", {"seq": 3, "delta": "正文片段"}),
        ("content_reset", {"seq": 4, "reason": "exit_gate_rewrite"}),
        ("context_compacted", {"seq": 5, "beforeTokens": 9000, "afterTokens": 3200, "keptMessages": 8}),
        (
            "step_start",
            {"seq": 6, "stepId": "s1", "toolName": "search", "title": "检索", "stepIndex": 1, "phase": "discover"},
        ),
        (
            "step_retry",
            {
                "seq": 7,
                "stepId": "s1",
                "attempt": 1,
                "maxAttempts": 3,
                "reasonCode": "SQL_GUARD",
                "reasonText": "需要限定过滤条件",
                "fixHint": "补充 LIMIT 或时间窗",
            },
        ),
        ("step_end", {"seq": 8, "stepId": "s1", "status": "ok", "latencyMs": 32, "ok": True, "masked": False}),
        (
            "subagent_step",
            {
                "seq": 9,
                "parentStepId": "s2",
                "subagentId": "sub_1",
                "subagentTitle": "子调研",
                "stepId": "ss1",
                "status": "ok",
                "title": "读取明细",
            },
        ),
        ("chart", {"seq": 10, "chartId": "ch_1", "chartType": "bar", "title": "柱图", "option": {}}),
        (
            "custom_artifact",
            {
                "seq": 11,
                "artifactId": "art_canvas_1",
                "artifactType": "canvas",
                "title": "交互画布",
                "mode": "replace",
                "data": {"blocks": [{"kind": "kpi", "val": 99}]},
                "schemaVersion": "1.0",
            },
        ),
        (
            "evidence_table",
            {
                "seq": 12,
                "tableId": "t1",
                "title": "明细",
                "columns": ["A"],
                "rows": [{"A": 1}],
                "totalRows": 1,
                "maskedColumns": ["id_no"],
                "metadata": {"scopeCode": "org.exam"},
            },
        ),
        (
            "evidence_meta",
            {"seq": 13, "citations": [{"label": "体检空间"}], "metadata": {"sqlTrace": {"datasource": "starrocks"}}},
        ),
        (
            "hitl_request",
            {"seq": 14, "requestId": "h1", "kind": "approval", "prompt": "确认执行吗", "options": []},
        ),
        (
            "async_task_created",
            {"seq": 15, "taskUid": "tsk_1", "taskType": "deep_report", "title": "报告", "status": "queued"},
        ),
        ("async_task_updated", {"seq": 16, "taskUid": "tsk_1", "status": "running", "progressPct": 50}),
        (
            "phase_changed",
            {"seq": 19, "fromPhase": "ingress", "toPhase": "route", "step": 0, "reason": "turn_routing"},
        ),
        ("done", {"seq": 17, "finishReason": "stop", "usage": {"totalTokens": 100}, "totalMs": 800, "totalSteps": 2}),
        ("error", {"seq": 18, "errorCode": "LLM_TIMEOUT", "message": "超时", "retryable": True}),
    ]
    assert len(ALLOWED_EVENTS) == 19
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


def test_build_sse_frame_to_sse_and_v1_fields() -> None:
    """验证 build_sse_frame / to_sse 零往返构建及 metadata 收敛与 circuit_breaker 契约。"""
    tbl = build_sse_frame(
        5,
        "evidence_table",
        {
            "tableId": "t_1",
            "title": "空间明细",
            "columns": ["指标"],
            "rows": [[1]],
            "totalRows": 1,
            "metadata": {"scopeCode": "org.health", "scopeName": "健康域"},
        },
    )
    assert isinstance(tbl.payload, EvidenceTablePayload)
    assert tbl.payload.metadata["scopeCode"] == "org.health"
    assert tbl.payload.metadata["scopeName"] == "健康域"
    sse_str = tbl.to_sse()
    assert sse_str.startswith("id: 5\nevent: evidence_table\n")
    assert '"scopeCode": "org.health"' in sse_str

    done_frame = build_sse_frame(
        6,
        "done",
        {"finishReason": "circuit_breaker", "reasonDetail": "连续三次查询失败触发熔断", "usage": {}},
    )
    assert isinstance(done_frame.payload, DonePayload)
    assert done_frame.payload.reason_detail == "连续三次查询失败触发熔断"

    with pytest.raises(ProtocolValidationError):
        build_sse_frame(0, "content_delta", {"delta": "x"})
    with pytest.raises(ProtocolValidationError):
        build_sse_frame(1, "bad_event", {"delta": "x"})


def test_step_start_hidden_and_is_meta_contract() -> None:
    """验证 StepStartPayload 的 hidden 与 is_meta/isMeta 默认值、解析与 camelCase 往返。"""
    plain = build_sse_frame(1, "step_start", {"stepId": "s1", "toolName": "query", "title": "查询"})
    assert isinstance(plain.payload, StepStartPayload)
    assert plain.payload.hidden is False
    assert plain.payload.is_meta is False

    meta_frame = build_sse_frame(
        2,
        "step_start",
        {"stepId": "s2", "toolName": "expand", "title": "扩展工具", "hidden": True, "isMeta": True},
    )
    assert isinstance(meta_frame.payload, StepStartPayload)
    assert meta_frame.payload.hidden is True
    assert meta_frame.payload.is_meta is True
    sse_text = meta_frame.to_sse()
    assert '"hidden": true' in sse_text
    assert '"isMeta": true' in sse_text
    parsed = parse_sse_frame(sse_text)
    assert isinstance(parsed.payload, StepStartPayload)
    assert parsed.payload.hidden is True
    assert parsed.payload.is_meta is True

    # 原始字典输入严禁 snake_case，直接传入强类型 BaseModel 实例仍正常序列化
    with pytest.raises(ProtocolValidationError) as snake_exc:
        build_sse_frame(2, "step_start", {"stepId": "s2", "toolName": "expand", "title": "扩展工具", "is_meta": True})
    assert snake_exc.value.error_code == "INVALID_JSON_PAYLOAD"
    model_frame = build_sse_frame(
        2,
        "step_start",
        StepStartPayload(seq=2, step_id="s2", tool_name="expand", title="扩展工具", hidden=True, is_meta=True),
    )
    assert isinstance(model_frame.payload, StepStartPayload)
    assert model_frame.payload.is_meta is True

    with pytest.raises(ProtocolValidationError) as exc_info:
        format_sse_frame("phase_changed", {"seq": 3, "fromPhase": "ingress", "toPhase": "bogus"})
    assert exc_info.value.error_code == "INVALID_JSON_PAYLOAD"

    for bad_frame in (
        'event: phase_changed\ndata: {"seq": 4, "fromPhase": "ingress", "toPhase": "route", "step": true}\n\n',
        'event: phase_changed\ndata: {"seq": 5, "fromPhase": "ingress", "toPhase": "route", "isSubagent": "false"}\n\n',
        'event: error\ndata: {"seq": 6, "errorCode": "E", "message": "m", "retryable": null}\n\n',
        'event: step_start\ndata: {"seq": 7, "stepId": "s", "toolName": "t", "title": "t", "isMeta": "false"}\n\n',
        'event: step_retry\ndata: {"seq": 8, "stepId": "s", "attempt": true, "maxAttempts": 2, "reasonCode": "R"}\n\n',
        'event: subagent_step\ndata: {"seq": 9, "parentStepId": "p", "subagentId": "sa", '
        '"subagentTitle": "S", "stepId": "1", "status": "ok", "title": "t", "ok": "false"}\n\n',
        'event: context_compacted\ndata: {"seq": 10, "beforeTokens": true, "afterTokens": 0}\n\n',
        'event: run_started\ndata: {"seq": 11, "runId": "r", "conversationUid": "c", '
        '"mode": "m", "resumedFromSeq": "1"}\n\n',
        'event: done\ndata: {"seq": 12, "finishReason": "stop", "usage": {}, "totalMs": "100"}\n\n',
        'event: hitl_request\ndata: {"seq": 13, "requestId": "h", "kind": "approval", '
        '"prompt": "p", "multiSelect": "true", "options": []}\n\n',
        'event: run_started\ndata: {"seq": 14, "run_id": "r", "conversationUid": "c", "mode": "m"}\n\n',
        'event: step_start\ndata: {"seq": 15, "stepId": "", "toolName": "t", "title": "t"}\n\n',
        'event: hitl_request\ndata: {"seq": 16, "requestId": "h", "kind": "approval", '
        '"prompt": "p", "options": [{"id": "", "label": "bad"}]}\n\n',
    ):
        with pytest.raises(ProtocolValidationError):
            parse_sse_frame(bad_frame)

    # 跨行未闭合管道符不得吞并后续行
    from tidaltolabs.agent_protocol import extract_artifact_placeholders

    multiline = "第一行 [[artifact:canvas:a1|desc\n第二行 [[artifact:canvas:a2]] 结尾"
    assert [(p.artifact_type, p.artifact_id) for p in extract_artifact_placeholders(multiline)] == [("canvas", "a2")]


def test_b6_r2_frame_alignment_artifact_strict_and_conflict_aliases() -> None:
    """验证 SseEventFrame 类型与 seq 一致性、ArtifactRef.size_bytes 严格校验与冲突别名拦截。"""
    from pydantic import ValidationError

    from tidaltolabs.agent_protocol import ContentDeltaPayload, SseEventFrame

    # SseEventFrame payload 与 event 不匹配或 seq 不一致应拒绝
    with pytest.raises(ValidationError):
        SseEventFrame(event="done", seq=1, payload=ContentDeltaPayload(seq=1, delta="oops"))
    with pytest.raises(ValidationError):
        SseEventFrame(event="content_delta", seq=1, payload=ContentDeltaPayload(seq=2, delta="oops"))

    # build_sse_frame / format_sse_frame 同时传 snake+camel 必须拦截，禁止 snake_case 漏到线缆
    with pytest.raises(ProtocolValidationError):
        build_sse_frame(1, "run_started", {"run_id": "s", "runId": "c", "conversationUid": "c1", "mode": "m1"})
    with pytest.raises(ProtocolValidationError):
        format_sse_frame("step_start", {"seq": 1, "stepId": "s1", "tool_name": "a", "toolName": "b", "title": "t"})

    # ArtifactRef.size_bytes 严格非负整数校验
    for bad_size in (-1, True, "123"):
        bad_art = (
            f'event: async_task_updated\ndata: {{"seq":1,"taskUid":"t1","status":"succeeded",'
            f'"artifact":{{"artifactUid":"a1","filename":"x.pdf","mimeType":"application/pdf",'
            f'"sizeBytes":{json.dumps(bad_size)},"storageKey":"k1"}}}}\n\n'
        )
        with pytest.raises(ProtocolValidationError):
            parse_sse_frame(bad_art)
