"""M34a 协议加固回归测试：HitlFormField.metadata、reasoningTokens、签名透传与终态/归约统一。"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from tidaltolabs.agent_protocol import (
    AsyncTaskCreatedPayload,
    CanonicalMessage,
    ContentDeltaPayload,
    EvidenceMetaPayload,
    HitlFormField,
    HitlRequestPayload,
    ProtocolValidationError,
    SseEventFrame,
    ThinkingDeltaPayload,
    ToolCallBlock,
    TurnAuditRecord,
    TurnFrameAccumulator,
    TurnUsage,
    build_sse_frame,
    format_sse_frame,
    parse_sse_frame,
)


def test_hitl_form_field_metadata_roundtrip_and_validation() -> None:
    """HitlFormField.metadata 须经 Schema、Pydantic 与 SSE 往返完整保留且拒收 null/非对象。"""
    req = HitlRequestPayload(
        request_id="req_meta_1",
        kind="form",
        prompt="填写补充说明",
        fields=[
            HitlFormField(
                name="note",
                label="备注",
                field_type="textarea",
                metadata={"rows": 4, "maxLength": 500},
            )
        ],
    )
    assert req.fields[0].metadata == {"rows": 4, "maxLength": 500}

    wire = format_sse_frame(
        "hitl_request",
        {
            "seq": 1,
            "requestId": "req_meta_1",
            "kind": "form",
            "prompt": "填写补充说明",
            "fields": [
                {
                    "name": "note",
                    "label": "备注",
                    "fieldType": "textarea",
                    "metadata": {"rows": 4, "maxLength": 500},
                }
            ],
        },
    )
    parsed = parse_sse_frame(wire)
    assert parsed.event == "hitl_request"
    assert isinstance(parsed.payload.fields[0], HitlFormField)  # type: ignore[union-attr]
    assert parsed.payload.fields[0].metadata == {"rows": 4, "maxLength": 500}  # type: ignore[union-attr]

    with pytest.raises(ValidationError):
        HitlFormField.model_validate({"name": "note", "label": "备注", "metadata": None})
    with pytest.raises(ProtocolValidationError) as exc_info:
        parse_sse_frame(
            'id: 2\nevent: hitl_request\ndata: {"seq":2,"requestId":"r","kind":"form","prompt":"p",'
            '"fields":[{"name":"n","label":"l","metadata":null}]}\n\n'
        )
    assert exc_info.value.error_code == "INVALID_JSON_PAYLOAD"


def test_reasoning_tokens_and_signatures_roundtrip_and_rejection() -> None:
    """TurnUsage/TurnAuditRecord/DonePayload 支持 reasoningTokens；ThinkingDelta/ToolCall 支持 signature。"""
    usage = TurnUsage(prompt_tokens=100, completion_tokens=60, total_tokens=160, reasoning_tokens=24)
    assert usage.model_dump(by_alias=True)["reasoningTokens"] == 24

    audit = TurnAuditRecord(
        run_id="r1",
        conversation_uid="c1",
        user_id="u1",
        prompt_tokens=100,
        completion_tokens=60,
        total_tokens=160,
        reasoning_tokens=24,
    )
    assert audit.model_dump(by_alias=True)["reasoningTokens"] == 24

    msg = CanonicalMessage(
        role="assistant",
        blocks=[ToolCallBlock(call_id="call_1", name="search", arguments={"q": "x"}, signature="tsig_1")],
    )
    dumped_msg = msg.model_dump(by_alias=True, exclude_none=True)
    assert dumped_msg["blocks"][0]["signature"] == "tsig_1"
    assert CanonicalMessage.model_validate(dumped_msg) == msg

    th_frame = parse_sse_frame(
        format_sse_frame("thinking_delta", {"seq": 1, "delta": "推理", "signature": "sig_think_1"})
    )
    assert isinstance(th_frame.payload, ThinkingDeltaPayload)
    assert th_frame.payload.signature == "sig_think_1"

    done_wire = format_sse_frame(
        "done",
        {
            "seq": 2,
            "finishReason": "stop",
            "usage": {"promptTokens": 10, "completionTokens": 20, "reasoningTokens": 8, "cacheHitPct": None},
        },
    )
    assert '"reasoningTokens": 8' in done_wire
    assert '"cacheHitPct"' not in done_wire

    for bad_usage in (
        {"reasoningTokens": -1},
        {"reasoningTokens": True},
        {"reasoningTokens": "8"},
        {"reasoningTokens": None},
        {"reasoning_tokens": 8},
        {"cacheHitPct": -0.1},
        {"cacheHitPct": True},
        "not_a_dict",
    ):
        with pytest.raises(ProtocolValidationError) as exc_info:
            build_sse_frame(3, "done", {"finishReason": "stop", "usage": bad_usage})
        assert exc_info.value.error_code == "INVALID_JSON_PAYLOAD"


def test_circuit_breaker_terminal_and_duplicate_step_start_preserve_existing() -> None:
    """circuit_breaker 统一收敛 failed/error 且运行步骤标 error；重复 step_start 保留既有关系与历史。"""
    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r_cb", "conversationUid": "c_cb", "mode": "default"}))
    acc.apply(
        build_sse_frame(
            2,
            "step_start",
            {
                "stepId": "s1",
                "toolName": "sql",
                "title": "首次执行",
                "toolCallId": "tc_1",
                "parentStepId": "p_0",
                "subagentId": "sub_0",
                "subagentTitle": "父步骤",
            },
        )
    )
    acc.apply(build_sse_frame(3, "step_retry", {"stepId": "s1", "attempt": 1, "maxAttempts": 2, "reasonCode": "RETRY"}))
    acc.apply(
        build_sse_frame(
            4,
            "subagent_step",
            {
                "parentStepId": "s1",
                "subagentId": "sa_1",
                "subagentTitle": "子任务",
                "stepId": "ss_1",
                "status": "running",
                "title": "子步骤",
            },
        )
    )
    # 重复 step_start 未提供关系标识时必须保留既有字段及 retries/subagent_steps
    acc.apply(build_sse_frame(5, "step_start", {"stepId": "s1", "toolName": "sql", "title": "重试执行"}))
    mid_step = acc.to_snapshot().steps[0]
    assert mid_step.title == "重试执行"
    assert mid_step.tool_call_id == "tc_1"
    assert mid_step.parent_step_id == "p_0"
    assert mid_step.subagent_id == "sub_0"
    assert mid_step.subagent_title == "父步骤"
    assert len(mid_step.retries) == 1
    assert len(mid_step.subagent_steps) == 1

    acc.apply(build_sse_frame(6, "done", {"finishReason": "circuit_breaker", "reasonDetail": "触发熔断"}))
    snap = acc.to_snapshot()
    assert snap.phase == "failed"
    assert snap.status == "error"
    assert snap.steps[0].status == "error"
    assert snap.steps[0].ok is False
    assert snap.steps[0].subagent_steps[0].status == "error"

    # 若 phase 已提前进入 done 终态，严守终态单调保护：后续 done(circuit_breaker) 保持 done/completed
    acc2 = TurnFrameAccumulator()
    acc2.apply(build_sse_frame(1, "run_started", {"runId": "r_cb2", "conversationUid": "c2", "mode": "default"}))
    acc2.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "finalize"}))
    acc2.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "finalize", "toPhase": "done"}))
    acc2.apply(build_sse_frame(4, "done", {"finishReason": "circuit_breaker"}))
    snap2 = acc2.to_snapshot()
    assert snap2.phase == "done"
    assert snap2.status == "completed"

    # 若 phase 已进入 failed 终态，后续 done(stop) 须保持 failed/error 且残余 running 步骤标 error
    acc3 = TurnFrameAccumulator()
    acc3.apply(build_sse_frame(1, "run_started", {"runId": "r_cb3", "conversationUid": "c3", "mode": "default"}))
    acc3.apply(build_sse_frame(2, "step_start", {"stepId": "s_run", "toolName": "sql", "title": "查询"}))
    acc3.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "ingress", "toPhase": "failed"}))
    acc3.apply(build_sse_frame(4, "done", {"finishReason": "stop"}))
    snap3 = acc3.to_snapshot()
    assert snap3.phase == "failed"
    assert snap3.status == "error"
    assert snap3.steps[0].status == "error"
    assert snap3.steps[0].ok is False


def test_sse_event_frame_model_validate_dispatches_by_event() -> None:
    """SseEventFrame.model_validate(dict) 须按 event 精准派发对应 Payload 子模型（含扩展字段）。"""
    f_delta = SseEventFrame.model_validate({"event": "content_delta", "seq": 1, "payload": {"seq": 1, "delta": "hi"}})
    assert isinstance(f_delta.payload, ContentDeltaPayload)
    assert f_delta.payload.delta == "hi"

    f_task = SseEventFrame.model_validate(
        {
            "event": "async_task_created",
            "seq": 2,
            "payload": {
                "seq": 2,
                "taskUid": "tsk_1",
                "taskType": "report",
                "title": "报告",
                "status": "queued",
            },
        }
    )
    assert isinstance(f_task.payload, AsyncTaskCreatedPayload)
    assert f_task.payload.task_uid == "tsk_1"

    raw_meta = {
        "event": "evidence_meta",
        "seq": 3,
        "payload": {"seq": 3, "citations": [{"id": "c1"}], "futureExt": "ok"},
    }
    f_meta = SseEventFrame.model_validate(raw_meta)
    assert isinstance(f_meta.payload, EvidenceMetaPayload)
    assert f_meta.payload.citations == [{"id": "c1"}]
    assert f_meta.payload.model_extra == {"futureExt": "ok"}
    # 不原地篡改调用方原始 dict
    assert isinstance(raw_meta["payload"], dict)

    # 类型错配时拒绝
    with pytest.raises(ValidationError):
        SseEventFrame.model_validate({"event": "content_delta", "seq": 4, "payload": {"seq": 4}})

    # 线缆级校验：严禁 snake_case 字段绕过 model_validate（含顶层与嵌套）
    with pytest.raises(ValidationError, match="snake_case"):
        SseEventFrame.model_validate({"event": "done", "seq": 5, "payload": {"seq": 5, "finish_reason": "stop"}})

    with pytest.raises(ValidationError, match="snake_case"):
        SseEventFrame.model_validate(
            {
                "event": "done",
                "seq": 6,
                "payload": {"seq": 6, "finishReason": "stop", "usage": {"prompt_tokens": 1}},
            }
        )

    # 线缆级校验：严禁 NaN/Infinity 绕过 model_validate
    with pytest.raises(ValidationError, match="非有限浮点数"):
        SseEventFrame.model_validate(
            {
                "event": "evidence_meta",
                "seq": 7,
                "payload": {"seq": 7, "citations": [{"score": float("nan")}]},
            }
        )


def test_terminal_done_does_not_overwrite_existing_metadata() -> None:
    """进入终态后收到迟到 done 帧时，仅补空缺字段，绝不覆写既有 finish_reason/usage/telemetry 等元信息。"""
    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r_term", "conversationUid": "c_term", "mode": "default"}))
    acc.apply(
        build_sse_frame(
            2,
            "done",
            {
                "finishReason": "stop",
                "reasonDetail": "正常完成",
                "usage": {"promptTokens": 12, "completionTokens": 8},
                "telemetry": {"model": "m1"},
                "totalMs": 321,
                "totalSteps": 2,
            },
        )
    )
    # 通过公开入口 apply 重放迟到 done 帧
    acc.apply(
        build_sse_frame(
            3,
            "done",
            {
                "finishReason": "circuit_breaker",
                "reasonDetail": "不应覆写",
                "usage": {"promptTokens": 999},
                "telemetry": {"model": "m2"},
                "totalMs": 9999,
                "totalSteps": 99,
            },
        )
    )
    snap = acc.to_snapshot()
    assert snap.phase == "done"
    assert snap.status == "completed"
    assert snap.finish_reason == "stop"
    assert snap.reason_detail == "正常完成"
    assert snap.usage == {"promptTokens": 12, "completionTokens": 8}
    assert snap.telemetry == {"model": "m1"}
    assert snap.total_ms == 321
    assert snap.total_steps == 2

    # 即使直接触发 _apply_done（模拟终态 phase 已置位且已有元信息），同样不得覆写既有元信息
    late_done = build_sse_frame(
        4,
        "done",
        {
            "finishReason": "circuit_breaker",
            "reasonDetail": "迟到覆写",
            "usage": {"promptTokens": 999},
            "telemetry": {"model": "m3"},
            "totalMs": 8888,
            "totalSteps": 88,
        },
    ).payload
    acc._apply_done(late_done)  # type: ignore[arg-type]
    snap_after = acc.to_snapshot()
    assert snap_after.phase == "done"
    assert snap_after.status == "completed"
    assert snap_after.finish_reason == "stop"
    assert snap_after.reason_detail == "正常完成"
    assert snap_after.usage == {"promptTokens": 12, "completionTokens": 8}
    assert snap_after.telemetry == {"model": "m1"}
    assert snap_after.total_ms == 321
    assert snap_after.total_steps == 2

    # 终态 phase 已由 phase_changed 置位但元信息尚空时，首次 done 帧应正常补空
    acc_fill = TurnFrameAccumulator()
    acc_fill.apply(
        build_sse_frame(1, "run_started", {"runId": "r_fill", "conversationUid": "c_fill", "mode": "default"})
    )
    acc_fill.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "finalize"}))
    acc_fill.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "finalize", "toPhase": "done"}))
    acc_fill.apply(
        build_sse_frame(
            4,
            "done",
            {
                "finishReason": "stop",
                "reasonDetail": "补空明细",
                "usage": {"promptTokens": 42},
                "telemetry": {"traceId": "t1"},
                "totalMs": 100,
                "totalSteps": 1,
            },
        )
    )
    snap_fill = acc_fill.to_snapshot()
    assert snap_fill.phase == "done"
    assert snap_fill.status == "completed"
    assert snap_fill.finish_reason == "stop"
    assert snap_fill.reason_detail == "补空明细"
    assert snap_fill.usage == {"promptTokens": 42}
    assert snap_fill.telemetry == {"traceId": "t1"}
    assert snap_fill.total_ms == 100
    assert snap_fill.total_steps == 1


def test_citation_signature_rejects_non_finite_and_cycles() -> None:
    """_citation_signature 复用 _assert_json_finite，拦截 NaN/Infinity/循环引用。"""
    acc = TurnFrameAccumulator()
    with pytest.raises(ProtocolValidationError) as exc_nan:
        acc.apply(build_sse_frame(1, "evidence_meta", {"citations": [{"score": float("nan")}]}))
    assert exc_nan.value.error_code == "INVALID_JSON_PAYLOAD"

    with pytest.raises(ProtocolValidationError) as exc_inf:
        acc.apply(build_sse_frame(2, "evidence_meta", {"citations": [{"score": float("inf")}]}))
    assert exc_inf.value.error_code == "INVALID_JSON_PAYLOAD"

    from tidaltolabs.agent_protocol.snapshot_models import _citation_signature

    cyclic: dict[str, object] = {}
    cyclic["self"] = cyclic
    with pytest.raises(ProtocolValidationError) as exc_cyc:
        _citation_signature(cyclic)
    assert exc_cyc.value.error_code == "INVALID_JSON_PAYLOAD"

    # DAG 非循环共享对象允许通过
    shared = {"k": 1}
    assert _citation_signature({"a": shared, "b": shared}) == '{"a":{"k":1},"b":{"k":1}}'
