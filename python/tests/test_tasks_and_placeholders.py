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
