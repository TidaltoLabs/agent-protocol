"""任务账本、遥测模型与图表占位符工具单元测试。"""

from __future__ import annotations

from tidaltolabs.agent_protocol import (
    ArtifactRef,
    AsyncTaskRecord,
    DecisionTelemetry,
    HitlOption,
    HitlRequestPayload,
    TurnUsage,
    extract_chart_placeholders,
    merge_task_record,
    normalize_task_status,
    strip_dangling_chart_placeholders,
)


def test_task_usage_and_telemetry_camel_serialization() -> None:
    """验证 TurnUsage、AsyncTaskRecord、HitlRequestPayload 与 DecisionTelemetry camelCase 输出。"""
    usage = TurnUsage(prompt_tokens=100, completion_tokens=50, total_tokens=150, cached_tokens=80, cache_hit_pct=80.0)
    assert usage.model_dump(by_alias=True)["cachedTokens"] == 80

    art = ArtifactRef(
        artifact_uid="art_1",
        filename="report.pdf",
        mime_type="application/pdf",
        size_bytes=2048,
        storage_key="reports/2026/art_1.pdf",
    )
    task = AsyncTaskRecord(
        task_uid="tsk_1",
        task_type="deep_report",
        title="月度运营报告",
        status="succeeded",
        progress_pct=100,
        artifact=art,
    )
    task_json = task.model_dump(by_alias=True)
    assert task_json["taskUid"] == "tsk_1"
    assert task_json["artifact"]["sizeBytes"] == 2048

    hitl = HitlRequestPayload(
        request_id="req_1",
        kind="approval",
        prompt="确认运行？",
        options=[HitlOption(id="yes", label="批准")],
    )
    assert hitl.model_dump(by_alias=True)["requestId"] == "req_1"

    tel = DecisionTelemetry(system1_ready=True, guard_source="decision_model", guard_latency_ms=35)
    assert tel.model_dump(by_alias=True)["system1Ready"] is True


def test_chart_placeholder_extract_and_strip() -> None:
    """验证 [[chart:id]] 提取与悬空占位符自动剔除。"""
    text = "先看趋势：\n\n[[chart:ch_1]]\n\n\n再看不存在的：\n\n[[chart:ch_missing]]\n\n结论完成。"
    assert extract_chart_placeholders(text) == ["ch_1", "ch_missing"]
    cleaned = strip_dangling_chart_placeholders(text, ["ch_1"])
    assert "[[chart:ch_1]]" in cleaned
    assert "[[chart:ch_missing]]" not in cleaned
    assert "\n\n\n" not in cleaned


def test_hitl_payload_and_merge_task_record() -> None:
    """验证 HITL 扁平契约、严格 TaskStatus 校验与任务增量合并防回退。"""
    import pytest

    from tidaltolabs.agent_protocol import HitlResolution

    hitl = HitlRequestPayload.model_validate(
        {
            "requestId": "req_d1",
            "kind": "disambiguation",
            "entityType": "org",
            "prompt": "请选择目标指标或主体",
            "options": [
                {"id": "org_1", "label": "第一采油厂", "description": "主厂区"},
                {"id": "org_2", "label": "第二采油厂"},
            ],
        }
    )
    assert hitl.entity_type == "org"
    assert [opt.id for opt in hitl.options] == ["org_1", "org_2"]
    assert hitl.options[0].label == "第一采油厂"

    res = HitlResolution(request_id="req_d1", selected_option_id="org_1", action="confirm")
    assert res.model_dump(by_alias=True)["selectedOptionId"] == "org_1"

    assert normalize_task_status(" QUEUED ") == "queued"
    with pytest.raises(ValueError, match="pending"):
        normalize_task_status("pending")

    created = merge_task_record(
        None,
        {"taskUid": "tsk_9", "taskType": "excel_export", "title": "全量导出", "status": "queued"},
    )
    assert created.status == "queued"

    succeeded = merge_task_record(created, {"taskUid": "tsk_9", "status": "succeeded", "stage": "完成"})
    assert succeeded.status == "succeeded"
    assert succeeded.progress_pct == 100
    assert succeeded.title == "全量导出"

    # 终态后迟到的 running 事件不得回退终态
    late = merge_task_record(succeeded, {"taskUid": "tsk_9", "status": "running", "progressPct": 40})
    assert late.status == "succeeded"
    assert late.progress_pct == 100


def test_hitl_resolution_action_approved_consistency() -> None:
    """验证 HitlResolution 对 action 与 approved 的对称矛盾校验。"""
    import pytest
    from pydantic import ValidationError

    from tidaltolabs.agent_protocol import HitlResolution

    # 矛盾组合必须抛出 ValidationError 并包含明确的中文错误信息
    with pytest.raises(ValidationError, match="HITL 载荷矛盾：action='cancel' 时 approved 不能为 true。"):
        HitlResolution(request_id="req_c1", action="cancel", approved=True)

    with pytest.raises(ValidationError, match="HITL 载荷矛盾：action='revise' 时 approved 不能为 true。"):
        HitlResolution(request_id="req_r1", action="revise", approved=True)

    with pytest.raises(ValidationError, match="HITL 载荷矛盾：action='confirm' 时 approved 不能为 false。"):
        HitlResolution(request_id="req_ok1", action="confirm", approved=False)

    # 通过 camelCase 线缆字典反序列化也必须拦截
    with pytest.raises(ValidationError, match="HITL 载荷矛盾：action='revise' 时 approved 不能为 true。"):
        HitlResolution.model_validate({"requestId": "req_r2", "action": "revise", "approved": True})

    # 合法组合全部通过
    valid_cases: list[tuple[str | None, bool | None]] = [
        ("revise", False),
        ("revise", None),
        ("cancel", False),
        ("cancel", None),
        ("confirm", True),
        ("confirm", None),
        (None, True),
        (None, False),
        (None, None),
    ]
    for action, approved in valid_cases:
        res = HitlResolution.model_validate(
            {"requestId": f"req_{action}_{approved}", "action": action, "approved": approved}
        )
        assert res.action == action
        assert res.approved is approved
