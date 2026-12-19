"""TurnSnapshot、TurnFrameAccumulator、审计契约与结构化 HITL 表单单元测试。"""

from __future__ import annotations

from tidaltolabs.agent_protocol import (
    ALLOWED_TRANSITIONS,
    TERMINAL_TURN_PHASES,
    TURN_PHASES,
    HitlFormField,
    HitlOption,
    HitlRequestPayload,
    InvalidTransitionError,
    ToolAuditRecord,
    TransitionRecord,
    TurnAuditRecord,
    TurnFrameAccumulator,
    TurnSnapshot,
    build_sse_frame,
    extract_artifact_placeholders,
    is_allowed_transition,
    is_turn_phase,
    merge_task_record,
    strip_dangling_artifact_placeholders,
    validate_transition,
)


def test_artifact_placeholders_and_hitl_form_fields() -> None:
    """验证 [[artifact:<type>:<id>]] 占位符提取/清理以及动态表单 HITL 字段序列化。"""
    text = "先查看画布：\n\n[[artifact:canvas:doc_1|title=汇总]]\n\n[[artifact:code_diff:missing]]\n\n完成。"
    extracted = extract_artifact_placeholders(text)
    assert [(item.artifact_type, item.artifact_id) for item in extracted] == [
        ("canvas", "doc_1"),
        ("code_diff", "missing"),
    ]
    cleaned = strip_dangling_artifact_placeholders(text, ["canvas:doc_1"])
    assert "[[artifact:canvas:doc_1|title=汇总]]" in cleaned
    assert "missing" not in cleaned

    form_hitl = HitlRequestPayload(
        request_id="req_form_1",
        kind="form",
        prompt="请补充分析筛选参数",
        multi_select=True,
        submit_label="提交执行",
        initial_values={"dept": "one"},
        fields=[
            HitlFormField(
                name="dept",
                label="目标单位",
                field_type="select",
                required=True,
                options=[HitlOption(id="one", label="第一单位")],
            ),
            HitlFormField(name="windowDays", label="天数", field_type="number", default_value=30),
        ],
    )
    dumped = form_hitl.model_dump(by_alias=True)
    assert dumped["multiSelect"] is True
    assert dumped["submitLabel"] == "提交执行"
    assert dumped["fields"][0]["fieldType"] == "select"


def test_turn_frame_accumulator_and_audit_records() -> None:
    """验证 TurnFrameAccumulator 完整归约 19 类事件、custom_artifact 增量合并及悬空锚点清理。"""
    acc = TurnFrameAccumulator()
    frames = [
        build_sse_frame(1, "run_started", {"runId": "r_1", "conversationUid": "c_1", "mode": "data"}),
        build_sse_frame(2, "thinking_delta", {"delta": "分析需求", "elapsedMs": 150, "done": True}),
        build_sse_frame(3, "step_start", {"stepId": "s1", "toolName": "query", "title": "查询"}),
        build_sse_frame(
            4,
            "step_start",
            {"stepId": "s_meta", "toolName": "expand_tools", "title": "内部扩展", "hidden": True, "isMeta": True},
        ),
        build_sse_frame(
            5,
            "subagent_step",
            {
                "parentStepId": "s1",
                "subagentId": "sub_1",
                "subagentTitle": "子调研",
                "stepId": "ss_1",
                "status": "running",
                "title": "子查询",
                "stepIndex": 1,
                "phase": "execute_query",
                "category": "data_query",
                "toolName": "ws_run_sql",
                "argsSummary": {"limit": 10},
            },
        ),
        build_sse_frame(
            6,
            "subagent_step",
            {
                "parentStepId": "s1",
                "subagentId": "sub_1",
                "subagentTitle": "子调研",
                "stepId": "ss_1",
                "status": "ok",
                "title": "子查询",
                "latencyMs": 28,
                "ok": True,
                "summary": "命中 3 行",
                "resultSummary": {"rowCount": 3},
            },
        ),
        build_sse_frame(7, "step_retry", {"stepId": "s1", "attempt": 1, "maxAttempts": 2, "reasonCode": "SQL_LIMIT"}),
        build_sse_frame(8, "step_end", {"stepId": "s1", "status": "warn", "latencyMs": 40, "masked": True}),
        build_sse_frame(
            9,
            "custom_artifact",
            {
                "artifactId": "cv_1",
                "artifactType": "canvas",
                "title": "画布草稿",
                "mode": "replace",
                "data": {"items": ["A"], "summary": "首段"},
            },
        ),
        build_sse_frame(
            10,
            "custom_artifact",
            {
                "artifactId": "cv_1",
                "artifactType": "canvas",
                "title": "画布草稿",
                "mode": "append",
                "data": {"items": ["B"], "summary": "+二段"},
            },
        ),
        build_sse_frame(11, "content_delta", {"delta": "旧独白"}),
        build_sse_frame(12, "content_reset", {"reason": "rewrite"}),
        build_sse_frame(
            13,
            "content_delta",
            {"delta": "见画布：\n[[artifact:canvas:cv_1]]\n[[chart:missing]]"},
        ),
        build_sse_frame(
            14,
            "done",
            {"finishReason": "stop", "usage": {"totalTokens": 120}, "totalMs": 300, "totalSteps": 1},
        ),
    ]
    for f in frames:
        acc.apply(f)
    # 重复 seq 幂等跳过
    acc.apply(frames[-1])

    snap = acc.to_snapshot()
    assert snap.status == "completed"
    assert snap.thinking_elapsed_ms == 150
    assert snap.steps[0].status == "warn"
    assert snap.steps[0].masked is True
    assert snap.steps[0].hidden is False
    assert snap.steps[0].is_meta is False
    assert snap.steps[0].retries[0].reason_code == "SQL_LIMIT"
    assert snap.steps[0].subagent_steps[0].tool_name == "ws_run_sql"
    assert snap.steps[0].subagent_steps[0].latency_ms == 28
    assert snap.steps[0].subagent_steps[0].ok is True
    assert snap.steps[0].subagent_steps[0].args_summary == {"limit": 10}
    assert snap.steps[0].subagent_steps[0].step_index == 1
    assert snap.steps[0].subagent_steps[0].phase == "execute_query"
    assert snap.steps[0].subagent_steps[0].category == "data_query"
    assert snap.steps[0].subagent_steps[0].result_summary == {"rowCount": 3}
    assert snap.steps[1].hidden is True
    assert snap.steps[1].is_meta is True
    assert snap.custom_artifacts[0].data["items"] == ["A", "B"]
    assert snap.custom_artifacts[0].data["summary"] == "首段+二段"
    assert "[[artifact:canvas:cv_1]]" in snap.clean_content
    assert "missing" not in snap.clean_content

    turn_audit = TurnAuditRecord(
        run_id="r_1",
        conversation_uid="c_1",
        user_id="1001",
        mode="data",
        status="succeeded",
        total_steps=1,
        tool_call_count=1,
        latency_ms=300,
        ttft_ms=80,
        system1_ready=True,
        guard_source="decision_model",
    )
    tool_audit = ToolAuditRecord(
        audit_uid="aud_1",
        run_id="r_1",
        conversation_uid="c_1",
        user_id="1001",
        mode="data",
        step_id="s1",
        tool_name="query",
        status="warn",
        masked=True,
        retry_count=1,
        latency_ms=40,
    )
    assert turn_audit.model_dump(by_alias=True)["ttftMs"] == 80
    assert tool_audit.model_dump(by_alias=True)["auditUid"] == "aud_1"


def test_turn_snapshot_phase_and_transitions_backward_compat() -> None:
    """验证 1.0.0b1 新增 TurnPhase / TransitionRecord 双向校验及旧快照向后兼容。"""
    rec = TransitionRecord(
        from_phase="reconcile",
        to_phase="call_llm",
        step=2,
        reason="tools_ready",
        timestamp_ms=123456,
        metadata={"tier": 1},
    )
    dumped = rec.model_dump(by_alias=True)
    assert dumped["fromPhase"] == "reconcile"
    assert dumped["toPhase"] == "call_llm"
    assert dumped["timestampMs"] == 123456

    snap = TurnSnapshot.model_validate(
        {
            "runId": "r_2",
            "conversationUid": "c_2",
            "phase": "done",
            "transitions": [dumped],
        }
    )
    assert snap.phase == "done"
    assert len(snap.transitions) == 1
    assert snap.transitions[0].reason == "tools_ready"

    legacy_snap = TurnSnapshot.model_validate({"runId": "r_legacy"})
    assert legacy_snap.phase is None
    assert legacy_snap.transitions == []


def test_v1_beta2_lt_phases_accumulator_and_task_merge() -> None:
    """验证 12 态跃迁矩阵、phase_changed 原生归约、error 终态与 merge_task_record 冻结语义。"""
    import pytest

    assert len(TURN_PHASES) == 12
    assert "synthesis" in TURN_PHASES
    assert TERMINAL_TURN_PHASES == frozenset({"done", "failed", "cancelled", "parked_hitl"})
    assert is_turn_phase("synthesis") is True
    assert is_turn_phase("invalid_phase") is False
    assert is_allowed_transition("act_tools", "synthesis") is True
    assert is_allowed_transition("done", "call_llm") is False

    for term in TERMINAL_TURN_PHASES:
        assert ALLOWED_TRANSITIONS[term] == frozenset()
        with pytest.raises(InvalidTransitionError) as exc_info:
            validate_transition(term, "reconcile")
        assert exc_info.value.error_code == "INVALID_TRANSITION"

    # TurnFrameAccumulator 原生消费 phase_changed（并忽略子代理阶段对主轮覆盖）
    acc = TurnFrameAccumulator(run_id="r_lt", conversation_uid="c_lt", mode="default")
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r_lt", "conversationUid": "c_lt", "mode": "default"}))
    acc.apply(
        build_sse_frame(
            2,
            "phase_changed",
            {"fromPhase": "ingress", "toPhase": "route", "step": 0, "reason": "turn_routing"},
        )
    )
    acc.apply(
        build_sse_frame(
            3,
            "phase_changed",
            {
                "fromPhase": "call_llm",
                "toPhase": "act_tools",
                "step": 1,
                "reason": "sub_step",
                "isSubagent": True,
                "subagentId": "sub_1",
            },
        )
    )
    acc.apply(
        build_sse_frame(
            4,
            "phase_changed",
            {"fromPhase": "route", "toPhase": "reconcile", "step": 1, "reason": "step_1"},
        )
    )
    acc.apply(build_sse_frame(5, "error", {"errorCode": "BOOM", "message": "failed", "retryable": False}))
    snap = acc.to_snapshot()
    assert snap.phase == "failed"
    assert snap.status == "error"
    assert [t.to_phase for t in snap.transitions] == ["route", "reconcile"]

    # merge_task_record 终态后迟到活跃帧不得覆写 stage/errorMessage
    t1 = merge_task_record(
        None,
        {
            "taskUid": "tsk_1",
            "taskType": "report",
            "title": "月报",
            "status": "succeeded",
            "stage": "completed",
            "progressPct": 100,
        },
    )
    t2 = merge_task_record(
        t1,
        {"taskUid": "tsk_1", "status": "running", "stage": "old_stage", "progressPct": 20, "errorMessage": "stale"},
    )
    assert t2.status == "succeeded"
    assert t2.progress_pct == 100
    assert t2.stage == "completed"
    assert t2.error_message is None

    # TurnAuditStatus 支持 refused 与强类型 GuardSource
    refused_audit = TurnAuditRecord(
        run_id="r_ref",
        conversation_uid="c_ref",
        user_id="u1",
        status="refused",
        guard_source="rule",
        phase="done",
        transition_count=2,
    )
    assert refused_audit.status == "refused"
    assert refused_audit.phase == "done"


def test_persisted_models_ignore_unknown_future_fields() -> None:
    """验证持久化快照与审计模型在灰度回滚场景下可安全忽略未来版本新增字段。"""
    snap = TurnSnapshot.model_validate(
        {
            "runId": "r_future",
            "conversationUid": "c_future",
            "futureV11Field": "hello",
            "steps": [{"stepId": "s1", "toolName": "sql", "title": "查询", "futureStepAttr": 123}],
            "transitions": [{"fromPhase": "ingress", "toPhase": "route", "futureMeta": True}],
            "pendingHitl": {
                "requestId": "h1",
                "kind": "approval",
                "prompt": "确认",
                "futureHitlFlag": "x",
            },
            "tasks": [{"taskUid": "t1", "taskType": "export", "title": "导出", "status": "queued", "futureTask": 1}],
        }
    )
    assert snap.run_id == "r_future"
    assert len(snap.steps) == 1
    assert len(snap.transitions) == 1
    assert snap.pending_hitl is not None and snap.pending_hitl.request_id == "h1"

    turn_audit = TurnAuditRecord.model_validate(
        {"runId": "r1", "conversationUid": "c1", "userId": "u1", "futureAuditField": "ignored"}
    )
    assert turn_audit.run_id == "r1"

    tool_audit = ToolAuditRecord.model_validate(
        {"auditUid": "a1", "runId": "r1", "conversationUid": "c1", "userId": "u1", "toolName": "sql", "futureTool": 9}
    )
    assert tool_audit.audit_uid == "a1"


def test_b6_rc_accumulator_monotonicity_and_task_freeze() -> None:
    """验证 0 帧累加器状态、Error 终态单调保护、charts exclude_none 与 merge_task_record 元数据冻结。"""
    import pytest

    empty_acc = TurnFrameAccumulator(run_id="r0", conversation_uid="c0", mode="default")
    assert empty_acc.to_snapshot().status == "idle"

    # done 进入终态后迟到的 error 帧不得覆写 phase
    acc = TurnFrameAccumulator(run_id="r1", conversation_uid="c1", mode="default")
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r1", "conversationUid": "c1", "mode": "default"}))
    acc.apply(build_sse_frame(2, "chart", {"chartId": "c1", "chartType": "bar", "title": "柱图"}))
    acc.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "ingress", "toPhase": "finalize", "step": 0}))
    acc.apply(build_sse_frame(4, "phase_changed", {"fromPhase": "finalize", "toPhase": "done", "step": 0}))
    acc.apply(build_sse_frame(5, "done", {"finishReason": "stop", "usage": {}}))
    acc.apply(build_sse_frame(6, "error", {"errorCode": "LATE", "message": "late error", "retryable": False}))
    snap = acc.to_snapshot()
    assert snap.phase == "done"
    assert "diagramCode" not in snap.charts[0]

    # merge_task_record 终态冻结 title/summaryPayload/updatedAt 并拒绝非法 progressPct
    t1 = merge_task_record(
        None,
        {
            "taskUid": "tsk_lock",
            "taskType": "report",
            "title": "定稿标题",
            "status": "succeeded",
            "progressPct": 100,
            "summaryPayload": {"ver": 1},
            "updatedAt": "2026-12-14T10:00:00Z",
        },
    )
    t2 = merge_task_record(
        t1,
        {
            "taskUid": "tsk_lock",
            "status": "running",
            "title": "迟到篡改标题",
            "summaryPayload": {"ver": 2},
            "updatedAt": "2026-12-14T09:00:00Z",
        },
    )
    assert t2.title == "定稿标题"
    assert t2.summary_payload == {"ver": 1}
    assert t2.updated_at == t1.updated_at

    with pytest.raises(ValueError, match="progressPct"):
        merge_task_record(None, {"taskUid": "tsk_bad", "status": "running", "progressPct": 120})

    # done 进入终态后，迟到 content_delta / hitl_request 不得篡改终态快照内容或状态
    acc.apply(build_sse_frame(6, "content_delta", {"delta": "迟到正文"}))
    acc.apply(
        build_sse_frame(
            7,
            "hitl_request",
            {"requestId": "late_r", "kind": "approval", "prompt": "late"},
        )
    )
    snap_after = acc.to_snapshot()
    assert snap_after.status == "completed"
    assert snap_after.content == ""
    assert snap_after.pending_hitl is None

    # merge_task_record 终态冻结全部 5 个元信息字段
    t_full = merge_task_record(
        None,
        {
            "taskUid": "t_meta",
            "taskType": "pdf",
            "title": "导出",
            "status": "succeeded",
            "conversationUid": "c_orig",
            "ownerId": "u_orig",
            "workerId": "w_orig",
            "createdAt": "2026-12-14T08:00:00Z",
        },
    )
    t_late = merge_task_record(
        t_full,
        {
            "taskUid": "t_meta",
            "taskType": "excel",
            "status": "running",
            "conversationUid": "c_evil",
            "ownerId": "u_evil",
            "workerId": "w_evil",
            "createdAt": "2026-12-14T09:00:00Z",
        },
    )
    assert t_late.task_type == "pdf"
    assert t_late.conversation_uid == "c_orig"
    assert t_late.owner_id == "u_orig"
    assert t_late.worker_id == "w_orig"
    assert t_late.created_at == t_full.created_at
