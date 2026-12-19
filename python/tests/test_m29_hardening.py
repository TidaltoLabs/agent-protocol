"""M29a 协议加固回归测试：IsoDateTime、有限 JSON、WHATWG SSE、同终态防倒退与状态机收敛。"""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from tidaltolabs.agent_protocol import (
    ArtifactRef,
    ArtifactRefBlock,
    CanonicalMessage,
    ContentDeltaPayload,
    ImageBlock,
    InvalidTransitionError,
    ProtocolValidationError,
    TextBlock,
    ThinkingBlock,
    ToolCallBlock,
    ToolResultBlock,
    TurnFrameAccumulator,
    TurnUsage,
    build_sse_frame,
    format_sse_frame,
    merge_task_record,
    normalize_task_status,
    parse_sse_frame,
    strip_dangling_artifact_placeholders,
    strip_dangling_chart_placeholders,
)
from tidaltolabs.agent_protocol.events import _format_iso_datetime


def test_iso_datetime_strict_validation_and_formatting() -> None:
    """IsoDateTime 接受合法公历与 datetime 实例，拒收时间戳、非法日期与换行符。"""
    art_leap = ArtifactRef(
        artifact_uid="a1",
        filename="r.pdf",
        mime_type="application/pdf",
        size_bytes=12,
        storage_key="k",
        expires_at="2024-02-29T23:59:59Z",  # type: ignore[arg-type]
    )
    assert isinstance(art_leap.expires_at, datetime)
    assert _format_iso_datetime(art_leap.expires_at) == "2024-02-29T23:59:59Z"

    # datetime 实例与微秒去尾零、+00:00/-00:00 转 Z
    dt = datetime(2026, 12, 19, 10, 30, 0, 123000, tzinfo=timezone.utc)
    msg = CanonicalMessage(role="assistant", blocks=[TextBlock(text="ok")], created_at=dt)
    assert msg.created_at == dt
    assert _format_iso_datetime(dt) == "2026-12-19T10:30:00.123Z"

    for valid_str, expected in (
        ("2000-02-29T00:00:00+00:00", "2000-02-29T00:00:00Z"),
        ("2026-12-19T10:30:00-00:00", "2026-12-19T10:30:00Z"),
        ("2026-12-19T10:30:00.000000Z", "2026-12-19T10:30:00Z"),
        ("2026-12-19T10:30:00+0800", "2026-12-19T10:30:00+08:00"),
        ("2026-12-19", "2026-12-19T00:00:00"),
    ):
        a = ArtifactRef(
            artifact_uid="a",
            filename="f",
            mime_type="text/plain",
            size_bytes=0,
            storage_key="k",
            expires_at=valid_str,  # type: ignore[arg-type]
        )
        assert a.expires_at is not None
        assert _format_iso_datetime(a.expires_at) == expected

    for bad_val in (
        1765612800,
        1765612800.5,
        True,
        "1765612800",
        "2026-02-30T00:00:00Z",
        "2025-02-29T00:00:00Z",
        "1900-02-29T00:00:00Z",
        "2026-04-31T00:00:00Z",
        "2024-02-29T23:59:59Z\n",
    ):
        with pytest.raises(ValidationError):
            ArtifactRef(
                artifact_uid="a",
                filename="f",
                mime_type="text/plain",
                size_bytes=0,
                storage_key="k",
                expires_at=bad_val,  # type: ignore[arg-type]
            )


def test_canonical_message_and_blocks_ignore_unknown_fields() -> None:
    """CanonicalMessage 与全部 6 个 ContentBlock 子类应忽略未来扩展字段。"""
    msg = CanonicalMessage.model_validate(
        {
            "role": "assistant",
            "futureMsgField": "ignored",
            "blocks": [
                {"type": "text", "text": "t", "futureText": 1},
                {"type": "thinking", "thinking": "th", "futureThink": 2},
                {"type": "tool_call", "callId": "c1", "name": "sql", "futureCall": 3},
                {"type": "tool_result", "callId": "c1", "name": "sql", "content": "ok", "futureRes": 4},
                {"type": "image", "url": "https://x/a.png", "futureImg": 5},
                {"type": "artifact_ref", "taskUid": "u", "taskType": "pdf", "title": "t", "status": "done", "x": 6},
            ],
        }
    )
    assert isinstance(msg.blocks[0], TextBlock)
    assert isinstance(msg.blocks[1], ThinkingBlock)
    assert isinstance(msg.blocks[2], ToolCallBlock)
    assert isinstance(msg.blocks[3], ToolResultBlock)
    assert isinstance(msg.blocks[4], ImageBlock)
    assert isinstance(msg.blocks[5], ArtifactRefBlock)


def test_non_finite_numbers_and_cycles_rejected() -> None:
    """NaN / Inf / 1e999 / 循环引用必须被拒绝；DAG 共享引用允许通过。"""
    with pytest.raises(ValidationError):
        TurnUsage(cache_hit_pct=float("nan"))
    with pytest.raises(ValidationError):
        TurnUsage(cache_hit_pct=float("inf"))

    for bad_frame in (
        'id: 1\nevent: chart\ndata: {"seq":1,"chartId":"c","chartType":"bar","title":"t","option":{"x":NaN}}\n\n',
        'id: 2\nevent: chart\ndata: {"seq":2,"chartId":"c","chartType":"bar","title":"t","option":{"x":Infinity}}\n\n',
        'id: 3\nevent: chart\ndata: {"seq":3,"chartId":"c","chartType":"bar","title":"t","option":{"x":-Infinity}}\n\n',
        'id: 4\nevent: chart\ndata: {"seq":4,"chartId":"c","chartType":"bar","title":"t","option":{"x":1e999}}\n\n',
    ):
        with pytest.raises(ProtocolValidationError) as exc_info:
            parse_sse_frame(bad_frame)
        assert exc_info.value.error_code == "INVALID_JSON_PAYLOAD"

    with pytest.raises(ProtocolValidationError):
        build_sse_frame(1, "chart", {"chartId": "c", "chartType": "bar", "title": "t", "option": {"v": float("nan")}})
    with pytest.raises(ProtocolValidationError):
        format_sse_frame(
            "chart",
            {"seq": 1, "chartId": "c", "chartType": "bar", "title": "t", "option": {"v": float("inf")}},
        )

    # 通过 to_sse 拦截构建后被原地注入的 NaN
    ev = build_sse_frame(1, "content_delta", {"delta": "ok"})
    assert isinstance(ev.payload, ContentDeltaPayload)
    ev.payload.__pydantic_extra__ = {"injected": float("nan")}
    with pytest.raises(ProtocolValidationError):
        ev.to_sse()

    # 循环引用拒绝
    cyclic: dict[str, object] = {}
    cyclic["self"] = cyclic
    with pytest.raises(ProtocolValidationError):
        format_sse_frame("chart", {"seq": 1, "chartId": "c", "chartType": "bar", "title": "t", "option": cyclic})

    # DAG 非循环共享对象必须放行
    shared = {"k": 1}
    dag_sse = format_sse_frame(
        "chart",
        {"seq": 1, "chartId": "c", "chartType": "bar", "title": "t", "option": {"a": shared, "b": shared}},
    )
    assert '"a": {"k": 1}' in dag_sse


def test_whatwg_sse_parsing_rules() -> None:
    """严格对齐 WHATWG §9.2.6：BOM、独立 CR、注释、多行 data、双空格与 id/seq 校验。"""
    raw = '\ufeff:heartbeat\rid: 1\rid: 99\x00bad\revent: content_delta\rdata: {"seq": 1,\rdata: "delta": "hi"}\r\r'
    ev = parse_sse_frame(raw)
    assert ev.event == "content_delta"
    assert ev.seq == 1
    assert isinstance(ev.payload, ContentDeltaPayload)
    assert ev.payload.delta == "hi"

    # 多个合法 id: 取最后一个
    multi_id = 'id: 99\nid: 2\nevent: content_delta\ndata: {"seq": 2, "delta": "ok"}\n\n'
    assert parse_sse_frame(multi_id).seq == 2

    # 含无冒号字段行应安全忽略
    with_bare_line = 'barefield\nevent: content_delta\ndata: {"seq": 3, "delta": "ok"}\n\n'
    assert parse_sse_frame(with_bare_line).seq == 3

    # id 与 seq 冲突
    with pytest.raises(ProtocolValidationError) as exc_info:
        parse_sse_frame('id: 5\nevent: content_delta\ndata: {"seq": 4, "delta": "x"}\n\n')
    assert exc_info.value.error_code == "INVALID_JSON_PAYLOAD"

    # 双空格 event: 触发 UNKNOWN_EVENT_TYPE
    with pytest.raises(ProtocolValidationError) as exc_info2:
        parse_sse_frame('id: 4\nevent:  content_delta\ndata: {"seq": 4, "delta": "x"}\n\n')
    assert exc_info2.value.error_code == "UNKNOWN_EVENT_TYPE"


def test_task_merge_same_terminal_replay_and_error_type() -> None:
    """同终态重放防倒退、补填缺值、仅补 summary 缺键，并统一抛 ProtocolValidationError。"""
    with pytest.raises(ProtocolValidationError) as exc_info:
        normalize_task_status("pending")
    assert exc_info.value.error_code == "INVALID_JSON_PAYLOAD"
    with pytest.raises(ProtocolValidationError) as exc_info2:
        normalize_task_status(123)
    assert exc_info2.value.error_code == "INVALID_JSON_PAYLOAD"
    with pytest.raises(ProtocolValidationError) as exc_info3:
        merge_task_record(None, {"taskUid": "t1", "status": "queued", "createdAt": 12345})
    assert exc_info3.value.error_code == "INVALID_JSON_PAYLOAD"

    prev_failed = merge_task_record(
        None,
        {
            "taskUid": "t_fail",
            "taskType": "report",
            "title": "定稿标题",
            "status": "failed",
            "stage": "render",
            "progressPct": 60,
            "summaryPayload": {"fixed": 1},
        },
    )
    # 同终态重放：非法 progressPct 必须先报错
    with pytest.raises(ProtocolValidationError) as exc_info4:
        merge_task_record(prev_failed, {"taskUid": "t_fail", "status": "failed", "progressPct": 150})
    assert exc_info4.value.error_code == "INVALID_JSON_PAYLOAD"

    # 同终态重放：progressPct 禁止倒退；非空字段冻结；空字段允许补填；summary 仅补缺键
    replayed = merge_task_record(
        prev_failed,
        {
            "taskUid": "t_fail",
            "taskType": "evil_type",
            "title": "改写标题",
            "status": "failed",
            "stage": "evil_stage",
            "progressPct": 20,
            "errorMessage": "补填错误原因",
            "summaryPayload": {"fixed": 999, "extra": "ok"},
            "updatedAt": "2026-12-19T12:00:00Z",
        },
    )
    assert replayed.task_type == "report"
    assert replayed.title == "定稿标题"
    assert replayed.stage == "render"
    assert replayed.progress_pct == 60
    assert replayed.error_message == "补填错误原因"
    assert replayed.summary_payload == {"fixed": 1, "extra": "ok"}
    assert replayed.updated_at is not None

    # 同终态重放允许进度前进（max）
    progressed = merge_task_record(replayed, {"taskUid": "t_fail", "status": "failed", "progressPct": 80})
    assert progressed.progress_pct == 80

    # succeeded 始终锁 100
    prev_ok = merge_task_record(None, {"taskUid": "t_ok", "status": "succeeded", "progressPct": 40})
    replayed_ok = merge_task_record(prev_ok, {"taskUid": "t_ok", "status": "succeeded", "progressPct": 10})
    assert replayed_ok.progress_pct == 100


def test_accumulator_hardening_and_placeholders_no_noop_strip() -> None:
    """验证 strict_transitions、联合键、重复 step_start、citation 去重、防分裂终态与占位符原样返回。"""
    # 1. strict_transitions=True 抛出 InvalidTransitionError
    strict_acc = TurnFrameAccumulator(strict_transitions=True)
    strict_acc.apply(build_sse_frame(1, "run_started", {"runId": "r1", "conversationUid": "c1", "mode": "default"}))
    with pytest.raises(InvalidTransitionError):
        strict_acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "done"}))
    with pytest.raises(InvalidTransitionError):
        strict_acc.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "route", "toPhase": "reconcile"}))

    # 2. 非严格模式忽略非法跃迁与不连续跃迁，重复 step_start 清理 retries & subagent_steps
    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "hitl_request", {"requestId": "h1", "kind": "approval", "prompt": "p"}))
    acc.apply(build_sse_frame(2, "run_started", {"runId": "r2", "conversationUid": "c2", "mode": "default"}))
    assert acc.to_snapshot().pending_hitl is None

    acc.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "ingress", "toPhase": "done"}))
    assert acc.to_snapshot().phase == "ingress"
    assert acc.to_snapshot().transitions == []

    acc.apply(build_sse_frame(4, "step_start", {"stepId": "s1", "toolName": "sql", "title": "首次"}))
    acc.apply(build_sse_frame(5, "step_retry", {"stepId": "s1", "attempt": 1, "maxAttempts": 2, "reasonCode": "R"}))
    acc.apply(
        build_sse_frame(
            6,
            "subagent_step",
            {
                "parentStepId": "s1",
                "subagentId": "subA",
                "subagentTitle": "A",
                "stepId": "sub_1",
                "status": "ok",
                "title": "A1",
            },
        )
    )
    # 同一 step_id 但不同 subagent_id 必须作为独立条目保留
    acc.apply(
        build_sse_frame(
            7,
            "subagent_step",
            {
                "parentStepId": "s1",
                "subagentId": "subB",
                "subagentTitle": "B",
                "stepId": "sub_1",
                "status": "ok",
                "title": "B1",
            },
        )
    )
    assert len(acc.to_snapshot().steps[0].subagent_steps) == 2

    # 重复 step_start 与 TS 端统一：保留既有 retries 与 subagent_steps
    acc.apply(build_sse_frame(8, "step_start", {"stepId": "s1", "toolName": "sql", "title": "重来"}))
    step_reset = acc.to_snapshot().steps[0]
    assert len(step_reset.retries) == 1
    assert len(step_reset.subagent_steps) == 2
    assert step_reset.status == "running"
    assert step_reset.latency_ms == 0

    # citations JSON 签名去重增量合并
    acc.apply(
        build_sse_frame(
            9,
            "evidence_meta",
            {"citations": [{"id": "c1", "label": "A"}, {"id": "c1", "label": "A"}]},
        )
    )
    acc.apply(
        build_sse_frame(
            10,
            "evidence_meta",
            {"citations": [{"label": "A", "id": "c1"}, {"id": "c2", "label": "B"}]},
        )
    )
    assert acc.to_snapshot().citations == [{"id": "c1", "label": "A"}, {"id": "c2", "label": "B"}]

    # 3. phase 已在 failed 终态时收到 done -> status 必须对齐为 error（杜绝分裂快照）
    acc.apply(build_sse_frame(11, "phase_changed", {"fromPhase": "ingress", "toPhase": "failed"}))
    acc.apply(build_sse_frame(12, "done", {"finishReason": "stop", "usage": {}}))
    snap_failed = acc.to_snapshot()
    assert snap_failed.phase == "failed"
    assert snap_failed.status == "error"

    # 4. phase 已在 done 终态时收到 error -> 不得覆写 status 与 error
    acc_done = TurnFrameAccumulator()
    acc_done.apply(build_sse_frame(1, "run_started", {"runId": "r3", "conversationUid": "c3", "mode": "default"}))
    acc_done.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "finalize"}))
    acc_done.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "finalize", "toPhase": "done"}))
    acc_done.apply(build_sse_frame(4, "error", {"errorCode": "LATE", "message": "boom", "retryable": False}))
    snap_done = acc_done.to_snapshot()
    assert snap_done.phase == "done"
    assert snap_done.status == "completed"
    assert snap_done.error is None

    # 5. 无悬空占位符被移除时必须原样返回 text（保留首尾空白与多空行）
    untouched = "  前置空行\n\n\n[[chart:ch_ok]]\n\n[[artifact:canvas:a1]]  "
    assert strip_dangling_chart_placeholders(untouched, ["ch_ok"]) == untouched
    assert strip_dangling_artifact_placeholders(untouched, ["canvas:a1"]) == untouched


def test_review_fixes_terminal_guard_snake_dict_and_non_str_inputs() -> None:
    """回归：终态 phase 阻断非终态帧、format/build 字典拒收 snake_case、非字符串 guard/taskUid 拦截。"""
    from tidaltolabs.agent_protocol import StepStartPayload, normalize_guard_source

    # 1. phase_changed(ingress->failed) 后到达 hitl_request / content_delta / run_started 不得产生分裂快照
    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r_t", "conversationUid": "c_t", "mode": "default"}))
    acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "failed"}))
    acc.apply(build_sse_frame(3, "hitl_request", {"requestId": "late_h", "kind": "approval", "prompt": "p"}))
    acc.apply(build_sse_frame(4, "content_delta", {"delta": "late_content"}))
    acc.apply(build_sse_frame(5, "run_started", {"runId": "r_evil", "conversationUid": "c_evil", "mode": "evil"}))
    acc.apply(build_sse_frame(6, "step_start", {"stepId": "s_late", "toolName": "sql", "title": "迟到步骤"}))
    acc.apply(build_sse_frame(7, "chart", {"chartId": "c_late", "chartType": "bar", "title": "迟到图"}))
    acc.apply(
        build_sse_frame(
            8,
            "evidence_table",
            {"tableId": "t_late", "title": "表", "columns": [], "rows": [], "totalRows": 0},
        )
    )
    acc.apply(build_sse_frame(9, "evidence_meta", {"citations": [{"id": "late"}]}))
    snap = acc.to_snapshot()
    assert snap.phase == "failed"
    assert snap.status == "streaming"
    assert snap.run_id == "r_t"
    assert snap.content == ""
    assert snap.pending_hitl is None
    assert snap.steps == []
    assert snap.charts == []
    assert snap.evidence_tables == []
    assert snap.citations == []
    # 同终态尾帧 done 到来时仍应正确收敛 status="error"
    acc.apply(build_sse_frame(10, "done", {"finishReason": "stop", "usage": {}}))
    assert acc.to_snapshot().status == "error"
    assert acc.to_snapshot().phase == "failed"

    # 2. format_sse_frame / build_sse_frame 对原始字典拒收 snake_case，而 BaseModel 仍可通过
    with pytest.raises(ProtocolValidationError) as exc1:
        build_sse_frame(1, "run_started", {"run_id": "r1", "conversationUid": "c1", "mode": "default"})
    assert exc1.value.error_code == "INVALID_JSON_PAYLOAD"
    with pytest.raises(ProtocolValidationError) as exc2:
        format_sse_frame("run_started", {"seq": 1, "run_id": "r1", "conversationUid": "c1", "mode": "default"})
    assert exc2.value.error_code == "INVALID_JSON_PAYLOAD"
    with pytest.raises(ProtocolValidationError) as exc3:
        format_sse_frame(
            "hitl_request",
            {
                "seq": 1,
                "requestId": "h",
                "kind": "form",
                "prompt": "p",
                "fields": [{"name": "a", "label": "b", "field_type": "text"}],
            },
        )
    assert exc3.value.error_code == "INVALID_JSON_PAYLOAD"
    ok_raw = format_sse_frame(
        "step_start",
        StepStartPayload(seq=1, step_id="s1", tool_name="sql", title="查询", is_meta=True),
    )
    assert '"isMeta": true' in ok_raw

    # 3. normalize_guard_source 非字符串（含实现 __str__ 的对象）必须返回 None
    class FakeRule:
        def __str__(self) -> str:
            return "rule"

    assert normalize_guard_source(FakeRule()) is None
    assert normalize_guard_source(123) is None
    assert normalize_guard_source(["rule"]) is None

    # 4. merge_task_record 拒绝非字符串 taskUid
    with pytest.raises(ProtocolValidationError) as exc4:
        merge_task_record(None, {"taskUid": 123, "status": "queued"})
    assert exc4.value.error_code == "INVALID_JSON_PAYLOAD"
