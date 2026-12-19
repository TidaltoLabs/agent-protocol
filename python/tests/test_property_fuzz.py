"""基于 Hypothesis 的协议往返、日期时间、终态单调与快照一致性属性测试。"""

from __future__ import annotations

from datetime import datetime, timezone

from hypothesis import given, settings
from hypothesis import strategies as st

from tidaltolabs.agent_protocol import (
    TERMINAL_TASK_STATUSES,
    TERMINAL_TURN_PHASES,
    TurnFrameAccumulator,
    build_sse_frame,
    format_sse_frame,
    merge_task_record,
    parse_sse_frame,
)
from tidaltolabs.agent_protocol.events import _format_iso_datetime


@settings(max_examples=60)
@given(
    seq=st.integers(min_value=1, max_value=10_000),
    delta=st.text(min_size=0, max_size=200),
)
def test_content_delta_sse_roundtrip(seq: int, delta: str) -> None:
    """任意合法 seq 与 Unicode delta 均应无损往返序列化。"""
    raw = format_sse_frame("content_delta", {"seq": seq, "delta": delta})
    ev = parse_sse_frame(raw)
    assert ev.event == "content_delta"
    assert ev.seq == seq
    assert ev.payload.model_dump(mode="python", by_alias=True, exclude_none=True) == {"seq": seq, "delta": delta}


@settings(max_examples=60)
@given(
    dt=st.datetimes(
        min_value=datetime(1970, 1, 1),
        max_value=datetime(2100, 12, 31, 23, 59, 59),
        timezones=st.just(timezone.utc),
    )
)
def test_iso_datetime_artifact_roundtrip(dt: datetime) -> None:
    """任意 UTC datetime 经 format -> parse 往返应保持微秒级精确等价。"""
    iso = _format_iso_datetime(dt)
    raw = format_sse_frame(
        "async_task_updated",
        {
            "seq": 1,
            "taskUid": "tsk_fuzz",
            "status": "succeeded",
            "artifact": {
                "artifactUid": "art_fuzz",
                "filename": "a.bin",
                "mimeType": "application/octet-stream",
                "sizeBytes": 0,
                "storageKey": "k/a",
                "expiresAt": iso,
            },
        },
    )
    parsed = parse_sse_frame(raw)
    dumped = parsed.payload.model_dump(mode="python", by_alias=True, exclude_none=True)
    assert _format_iso_datetime(dumped["artifact"]["expiresAt"]) == iso


@settings(max_examples=60)
@given(
    term_status=st.sampled_from(sorted(TERMINAL_TASK_STATUSES)),
    prev_pct=st.integers(min_value=0, max_value=100),
    new_pct=st.integers(min_value=0, max_value=100),
)
def test_merge_task_record_same_terminal_monotonic(term_status: str, prev_pct: int, new_pct: int) -> None:
    """同终态重放进度必须严格单调不倒退，且 succeeded 恒锁 100。"""
    prev = merge_task_record(None, {"taskUid": "t_f", "status": term_status, "progressPct": prev_pct})
    nxt = merge_task_record(prev, {"taskUid": "t_f", "status": term_status, "progressPct": new_pct})
    assert nxt.status == term_status
    if term_status == "succeeded":
        assert nxt.progress_pct == 100
    else:
        assert nxt.progress_pct == max(prev_pct, new_pct)


@settings(max_examples=50)
@given(
    term_phase=st.sampled_from(sorted(TERMINAL_TURN_PHASES)),
    tail_event=st.sampled_from(["done", "error"]),
)
def test_accumulator_no_split_terminal_snapshot(term_phase: str, tail_event: str) -> None:
    """终态 phase 与尾帧 done/error 任意组合不得产生 status/phase 分裂快照。"""
    acc = TurnFrameAccumulator()
    acc.apply(build_sse_frame(1, "run_started", {"runId": "r", "conversationUid": "c", "mode": "default"}))
    if term_phase == "parked_hitl":
        acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "route"}))
        acc.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "route", "toPhase": "parked_hitl"}))
    elif term_phase == "done":
        acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "finalize"}))
        acc.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "finalize", "toPhase": "done"}))
    else:
        acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": term_phase}))

    if tail_event == "done":
        acc.apply(build_sse_frame(4, "done", {"finishReason": "stop", "usage": {}}))
    else:
        acc.apply(build_sse_frame(4, "error", {"errorCode": "E", "message": "m", "retryable": False}))

    snap = acc.to_snapshot()
    assert snap.phase == term_phase
    expected_status = {
        "done": "completed",
        "failed": "error",
        "cancelled": "cancelled",
        "parked_hitl": "awaiting_hitl",
    }[term_phase]
    assert snap.status == expected_status
