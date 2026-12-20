"""v1.2.0-rc.1 专项回归测试：ToolResultKind、随包 Golden Fixtures 与 R05 三项 P1 修复。"""

from __future__ import annotations

import pytest
from pydantic import BaseModel, ValidationError

from tidaltolabs.agent_protocol import (
    TOOL_RESULT_KINDS,
    CanonicalMessage,
    ContentDeltaPayload,
    DonePayload,
    ProtocolValidationError,
    RunStartedPayload,
    SsePayloadBase,
    ToolResultBlock,
    TurnFrameAccumulator,
    TurnUsage,
    build_sse_frame,
    format_sse_frame,
    load_golden_fixtures,
    load_sse_golden_cases,
    parse_sse_frame,
)


def test_tool_result_kind_default_omits_key_and_supports_all_six_values() -> None:
    """ToolResultBlock.result_kind 缺省时序列化绝对不输出 resultKind 键，并完整支持 6 枚举往返。"""
    expected = (
        "executed",
        "hitl_waiting",
        "hitl_sibling_skipped",
        "cancelled",
        "aborted",
        "pairing_repaired",
    )
    assert TOOL_RESULT_KINDS == expected

    default_block = ToolResultBlock(call_id="c0", name="lookup", content="ok")
    dumped_default = default_block.model_dump(by_alias=True, exclude_none=True)
    assert "resultKind" not in dumped_default
    assert dumped_default == {
        "type": "tool_result",
        "callId": "c0",
        "name": "lookup",
        "content": "ok",
        "isError": False,
    }

    for kind in TOOL_RESULT_KINDS:
        block = ToolResultBlock(call_id="c1", name="lookup", content="ok", result_kind=kind)
        dumped = block.model_dump(by_alias=True, exclude_none=True)
        assert dumped["resultKind"] == kind
        assert ToolResultBlock.model_validate(dumped) == block

    with pytest.raises(ValidationError):
        ToolResultBlock.model_validate(
            {"type": "tool_result", "callId": "c2", "name": "lookup", "content": "x", "resultKind": "invalid_kind"}
        )


def test_golden_fixtures_loader_and_all_three_suites() -> None:
    """核验 importlib.resources 加载器防路径穿越/防缓存污染，以及 3 份随包黄金夹具全部通过。"""
    with pytest.raises(ValueError):
        load_golden_fixtures("../_schema")
    with pytest.raises(ValueError):
        load_golden_fixtures("sub/sse-events")
    with pytest.raises(ValueError):
        load_golden_fixtures("")
    with pytest.raises(FileNotFoundError):
        load_golden_fixtures("non-existent-fixture")

    # 深拷贝隔离：修改返回结果不得污染缓存
    sse_copy = load_golden_fixtures("sse-events")
    sse_copy["mutated"] = True
    assert "mutated" not in load_golden_fixtures("sse-events")

    # 1. sse-events.json
    sse_cases = load_sse_golden_cases()
    assert len(sse_cases) > 30
    for case in sse_cases:
        if case["expectValid"]:
            frame = parse_sse_frame(case["frame"])
            assert frame.event == case["expectedEvent"]
            assert frame.seq == case["expectedSeq"]
        else:
            with pytest.raises(ProtocolValidationError) as exc_info:
                parse_sse_frame(case["frame"])
            assert exc_info.value.error_code == case["expectedError"]

    # 2. canonical-messages.json
    msg_fx = load_golden_fixtures("canonical-messages.json")
    for case in msg_fx["cases"]:
        if case["expectValid"]:
            msg = CanonicalMessage.model_validate(case["message"])
            dumped = msg.model_dump(mode="python", by_alias=True, exclude_none=True)
            for omitted_key in case.get("expectOmitKeys", []):
                for block in dumped["blocks"]:
                    assert omitted_key not in block
            assert CanonicalMessage.model_validate(dumped) == msg
        else:
            with pytest.raises(ValidationError):
                CanonicalMessage.model_validate(case["message"])

    # 3. turn-snapshots.json
    snap_fx = load_golden_fixtures("turn-snapshots")
    for case in snap_fx["cases"]:
        acc = TurnFrameAccumulator()
        for fr in case["frames"]:
            raw = format_sse_frame(fr["event"], fr["payload"])
            acc.apply(parse_sse_frame(raw))
        actual = acc.to_snapshot().model_dump(mode="python", by_alias=True, exclude_none=True)
        assert actual == case["expectedSnapshot"], f"快照黄金用例不匹配: {case['id']}"


def test_p1_cross_event_basemodel_payload_rejected() -> None:
    """R05 P1-1：禁止跨事件 SsePayloadBase 实例混入 extra 污染目标事件线缆帧。"""
    wrong_run = RunStartedPayload(seq=1, run_id="r1", conversation_uid="c1", mode="default")
    wrong_done = DonePayload(seq=2, finish_reason="stop", usage={})
    base_only = SsePayloadBase(seq=3)

    for bad in (wrong_run, wrong_done, base_only):
        with pytest.raises(ProtocolValidationError) as exc_build:
            build_sse_frame(1, "content_delta", bad)
        assert exc_build.value.error_code == "INVALID_JSON_PAYLOAD"
        with pytest.raises(ProtocolValidationError) as exc_fmt:
            format_sse_frame("content_delta", bad)
        assert exc_fmt.value.error_code == "INVALID_JSON_PAYLOAD"

    # 合法同事件 BaseModel 与普通非 SsePayloadBase 自定义兼容 BaseModel 仍须放行
    ok_model = ContentDeltaPayload(seq=4, delta="hello")
    assert build_sse_frame(4, "content_delta", ok_model).payload.delta == "hello"  # type: ignore[union-attr]

    class ExternalDelta(BaseModel):
        seq: int
        delta: str

    ext = ExternalDelta(seq=5, delta="world")
    assert "world" in format_sse_frame("content_delta", ext)
    assert parse_sse_frame(format_sse_frame("content_delta", {"seq": 6, "delta": "map"})).seq == 6

    # 外部自定义 BaseModel 若携带 snake_case 顶层或嵌套键，同样必须被线缆校验拦截
    class ExternalRunStartedSnake(BaseModel):
        seq: int
        run_id: str
        conversationUid: str
        mode: str

    with pytest.raises(ProtocolValidationError) as exc_snake_top:
        build_sse_frame(
            7,
            "run_started",
            ExternalRunStartedSnake(seq=7, run_id="r1", conversationUid="c1", mode="default"),
        )
    assert exc_snake_top.value.error_code == "INVALID_JSON_PAYLOAD"

    class ExternalDoneNestedSnake(BaseModel):
        seq: int
        finishReason: str
        usage: dict[str, int]

    with pytest.raises(ProtocolValidationError) as exc_snake_nested:
        format_sse_frame(
            "done",
            ExternalDoneNestedSnake(seq=8, finishReason="stop", usage={"prompt_tokens": 10}),
        )
    assert exc_snake_nested.value.error_code == "INVALID_JSON_PAYLOAD"


def test_p1_error_in_non_failed_terminal_does_not_seal_hitl_done() -> None:
    """R05 P1-2：非 failed 终态收到 error 帧不得标错运行步骤，也不得封死后续合法 done(hitl_paused)。"""
    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r_h", "conversationUid": "c_h", "mode": "default"}))
    acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "route"}))
    acc.apply(build_sse_frame(3, "step_start", {"stepId": "s_wait", "toolName": "approve", "title": "审批"}))
    acc.apply(build_sse_frame(4, "phase_changed", {"fromPhase": "route", "toPhase": "parked_hitl"}))
    acc.apply(build_sse_frame(5, "error", {"errorCode": "LATE_ERR", "message": "迟到错误", "retryable": False}))

    mid = acc.to_snapshot()
    assert mid.phase == "parked_hitl"
    assert mid.status == "awaiting_hitl"
    assert mid.error is None
    assert mid.steps[0].status == "running"

    acc.apply(
        build_sse_frame(
            6,
            "done",
            {"finishReason": "hitl_paused", "usage": {"promptTokens": 12, "reasoningTokens": 3}},
        )
    )
    end = acc.to_snapshot()
    assert end.phase == "parked_hitl"
    assert end.status == "awaiting_hitl"
    assert end.finish_reason == "hitl_paused"
    assert end.usage == {"promptTokens": 12, "reasoningTokens": 3}
    assert end.steps[0].status == "warn"
    assert end.error is None


def test_p1_turn_usage_aligned_with_done_usage_schema() -> None:
    """R05 P1-3：TurnUsage 所有 token 与 cache_hit_pct 字段必须非负且严拒 bool。"""
    ok_usage = TurnUsage(
        prompt_tokens=10,
        completion_tokens=20,
        total_tokens=30,
        cached_tokens=5,
        reasoning_tokens=4,
        cache_hit_pct=0,
    )
    assert ok_usage.cache_hit_pct == 0.0

    for bad_kwargs in (
        {"prompt_tokens": -1},
        {"completion_tokens": -1},
        {"total_tokens": -1},
        {"cached_tokens": -1},
        {"reasoning_tokens": -1},
        {"cache_hit_pct": -0.01},
        {"prompt_tokens": True},
        {"completion_tokens": False},
        {"total_tokens": True},
        {"cached_tokens": False},
        {"reasoning_tokens": True},
        {"cache_hit_pct": True},
        {"cache_hit_pct": False},
        {"cache_hit_pct": "50.5"},
        {"prompt_tokens": "10"},
        {"cache_hit_pct": float("nan")},
        {"cache_hit_pct": float("inf")},
    ):
        with pytest.raises(ValidationError):
            TurnUsage(**bad_kwargs)


def test_release_check_boundary_and_init_version(tmp_path: object) -> None:
    """v1.2.0-rc.3：release_check.py 必须按精确版本边界匹配 CHANGELOG 并校验 __version__。"""
    import pathlib
    import subprocess
    import sys

    assert isinstance(tmp_path, pathlib.Path)
    script = pathlib.Path(__file__).resolve().parents[2] / ".github" / "scripts" / "release_check.py"

    (tmp_path / "python" / "src" / "tidaltolabs" / "agent_protocol").mkdir(parents=True)
    (tmp_path / "ts").mkdir(parents=True)
    (tmp_path / "python" / "pyproject.toml").write_text('[project]\nversion = "1.2.0"\n', encoding="utf-8")
    (tmp_path / "python" / "src" / "tidaltolabs" / "agent_protocol" / "__init__.py").write_text(
        '__version__ = "1.2.0"\n', encoding="utf-8"
    )
    (tmp_path / "ts" / "package.json").write_text('{"version": "1.2.0"}\n', encoding="utf-8")
    (tmp_path / "CHANGELOG.md").write_text(
        "# CHANGELOG\n\n## [1.2.0-rc.2] - 2026-12-21\n\n- rc2 内容\n",
        encoding="utf-8",
    )

    out_notes = tmp_path / "notes.md"
    res_boundary = subprocess.run(
        [sys.executable, str(script), "v1.2.0", str(out_notes)],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res_boundary.returncode != 0

    # 补齐精确 1.2.0 节但故意让 __version__ 失配，必须拦截
    (tmp_path / "CHANGELOG.md").write_text(
        "# CHANGELOG\n\n## [1.2.0] - 2026-12-22\n\n- 正式版\n",
        encoding="utf-8",
    )
    (tmp_path / "python" / "src" / "tidaltolabs" / "agent_protocol" / "__init__.py").write_text(
        '__version__ = "1.2.0rc2"\n', encoding="utf-8"
    )
    res_ver_mismatch = subprocess.run(
        [sys.executable, str(script), "v1.2.0", str(out_notes)],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res_ver_mismatch.returncode != 0
    assert "__version__" in res_ver_mismatch.stderr

    # 对齐后应通过
    (tmp_path / "python" / "src" / "tidaltolabs" / "agent_protocol" / "__init__.py").write_text(
        '__version__ = "1.2.0"\n', encoding="utf-8"
    )
    res_ok = subprocess.run(
        [sys.executable, str(script), "v1.2.0", str(out_notes)],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res_ok.returncode == 0, res_ok.stderr
