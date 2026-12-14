"""M06 agent-protocol v1.0.0-beta.4 回归与新契约单测。"""

from __future__ import annotations

from tidaltolabs.agent_protocol import (
    AsyncTaskRecord,
    HitlFormField,
    HitlRequestPayload,
    TurnAuditRecord,
    TurnFrameAccumulator,
    build_sse_frame,
    merge_task_record,
    normalize_guard_source,
)


def test_guard_source_before_validator_enforces_canonical_enums() -> None:
    """GuardSource 仅接受标准 4 枚举并做小写/空白归一，全面淘汰 0.x 历史别名。"""
    import pytest
    from pydantic import ValidationError

    assert normalize_guard_source(" RULE ") == "rule"
    assert normalize_guard_source("decision_model") == "decision_model"
    assert normalize_guard_source("llm_fallback") == "llm_fallback"
    assert normalize_guard_source("fail_open") == "fail_open"
    assert normalize_guard_source("rule_fast_allow") is None
    assert normalize_guard_source("fast_path") is None
    assert normalize_guard_source("d3") is None
    assert normalize_guard_source("llm") is None

    rec = TurnAuditRecord(
        run_id="run_1",
        conversation_uid="conv_1",
        user_id="u1",
        mode="data",
        status="succeeded",
        guard_source=" RULE ",  # type: ignore[arg-type]
    )
    assert rec.guard_source == "rule"

    with pytest.raises(ValidationError):
        TurnAuditRecord.model_validate(
            {
                "run_id": "run_2",
                "conversation_uid": "conv_1",
                "user_id": "u1",
                "mode": "data",
                "status": "succeeded",
                "guard_source": "d3",
            }
        )

    # 空串/空白进入 Union 校验应归一化为 None 而非抛出 ValidationError；未知值与 TS 对齐返回 None
    empty_rec = TurnAuditRecord(
        run_id="run_3",
        conversation_uid="conv_1",
        user_id="u1",
        mode="data",
        status="succeeded",
        guard_source="",  # type: ignore[arg-type]
    )
    assert empty_rec.guard_source is None
    assert normalize_guard_source("unknown_src") is None


def test_snapshot_step_record_preserves_subagent_and_tool_call_fields() -> None:
    """SnapshotStepRecord 补齐 tool_call_id/parent_step_id/subagent_id/subagent_title 四字段并透传。"""
    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r_step", "conversationUid": "c_step", "mode": "data"}))
    acc.apply(
        build_sse_frame(
            2,
            "step_start",
            {
                "stepId": "st_1",
                "toolName": "query",
                "title": "查询",
                "toolCallId": "tc_1",
                "parentStepId": "parent_0",
                "subagentId": "sub_1",
                "subagentTitle": "子任务",
            },
        )
    )
    snap = acc.to_snapshot()
    assert snap.steps[0].tool_call_id == "tc_1"
    assert snap.steps[0].parent_step_id == "parent_0"
    assert snap.steps[0].subagent_id == "sub_1"
    assert snap.steps[0].subagent_title == "子任务"


def test_task_status_expired_and_terminal_monotonic_merge() -> None:
    """TaskStatus 纳入 expired，且所有终态（含 interrupted/expired）禁止被任何异态覆盖。"""
    rec = AsyncTaskRecord(task_uid="t1", task_type="excel", title="导出", status="succeeded", progress_pct=100)
    # 终态收到迟到 cancelled 不得覆写 succeeded
    merged = merge_task_record(rec, {"taskUid": "t1", "status": "cancelled", "stage": "已取消"})
    assert merged.status == "succeeded"
    assert merged.progress_pct == 100

    # interrupted 终态收到迟到 running 不得复活
    interrupted = AsyncTaskRecord(
        task_uid="t2", task_type="report", title="报告", status="interrupted", progress_pct=40
    )
    merged2 = merge_task_record(interrupted, {"taskUid": "t2", "status": "running", "progressPct": 50})
    assert merged2.status == "interrupted"
    assert merged2.progress_pct == 40

    # expired 状态合法
    expired = AsyncTaskRecord(task_uid="t3", task_type="excel", title="导出", status="expired", progress_pct=100)
    assert expired.status == "expired"


def test_hitl_custom_input_fields_and_accumulator_no_phase_regression() -> None:
    """HITL 默认开放自定义输入出口，且 TurnFrameAccumulator 不因 hitl_request 抢跑而倒退 phase。"""
    req = HitlRequestPayload(
        request_id="req_1",
        kind="form",
        prompt="确认导出范围",
        fields=[HitlFormField(name="cols", label="导出列", field_type="multiselect", allow_custom=True)],
        custom_input_label="自定义补充",
        custom_input_placeholder="可输入其他筛选条件",
    )
    assert req.allow_custom_input is True
    assert req.fields[0].allow_custom is True

    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r1", "conversationUid": "c1", "mode": "data"}))
    acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "route", "step": 0}))
    acc.apply(
        build_sse_frame(
            3,
            "step_start",
            {"stepId": "s1", "toolName": "query", "title": "查数"},
        )
    )
    acc.apply(
        build_sse_frame(
            4,
            "hitl_request",
            {
                "requestId": "req_1",
                "kind": "form",
                "prompt": "确认大纲",
                "allowCustomInput": True,
                "customInputPlaceholder": "输入调整建议",
            },
        )
    )
    acc.apply(build_sse_frame(5, "phase_changed", {"fromPhase": "route", "toPhase": "finalize", "step": 0}))
    acc.apply(build_sse_frame(6, "phase_changed", {"fromPhase": "finalize", "toPhase": "parked_hitl", "step": 0}))
    acc.apply(build_sse_frame(7, "done", {"finishReason": "hitl_paused", "usage": {}}))

    snap = acc.to_snapshot()
    assert snap.phase == "parked_hitl"
    assert snap.status == "awaiting_hitl"
    assert snap.pending_hitl is not None
    assert snap.pending_hitl.allow_custom_input is True
    assert snap.pending_hitl.custom_input_placeholder == "输入调整建议"
    # 终态自动收敛残余 running 步骤
    assert snap.steps[0].status == "warn"


def test_subagent_step_warn_and_enforce_monotonic_seq_false() -> None:
    """SubagentStep 支持 warn 状态；TurnFrameAccumulator 支持 enforce_monotonic_seq=False。"""
    acc = TurnFrameAccumulator(enforce_monotonic_seq=False)
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r1", "conversationUid": "c1", "mode": "data"}))
    acc.apply(
        build_sse_frame(
            1,
            "subagent_step",
            {
                "parentStepId": "p1",
                "subagentId": "sub1",
                "subagentTitle": "子任务",
                "stepId": "sub_s1",
                "status": "warn",
                "title": "部分数据为空",
            },
        )
    )
    snap = acc.to_snapshot()
    assert len(snap.steps) == 1
    assert snap.steps[0].subagent_steps[0].status == "warn"

    # 验证重复 step_start 清零旧终态字段且保持 latency_ms=0（可完整通过 TurnSnapshot.model_validate 往返）
    from tidaltolabs.agent_protocol import TurnSnapshot

    acc_dup = TurnFrameAccumulator()
    acc_dup.apply(build_sse_frame(1, "run_started", {"runId": "r2", "conversationUid": "c2", "mode": "data"}))
    acc_dup.apply(build_sse_frame(2, "step_start", {"stepId": "s_dup", "toolName": "sql", "title": "首次"}))
    acc_dup.apply(
        build_sse_frame(
            3,
            "step_end",
            {"stepId": "s_dup", "status": "error", "latencyMs": 120, "masked": True, "errorCode": "E1"},
        )
    )
    acc_dup.apply(build_sse_frame(4, "step_start", {"stepId": "s_dup", "toolName": "sql", "title": "重试"}))
    dumped = acc_dup.to_snapshot().model_dump(by_alias=True)
    reloaded = TurnSnapshot.model_validate(dumped)
    assert reloaded.steps[0].status == "running"
    assert reloaded.steps[0].latency_ms == 0
    assert reloaded.steps[0].masked is False
    assert reloaded.steps[0].error_code is None

