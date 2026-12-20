"""基于 Hypothesis 的协议往返、全 19 类事件、Canonical 消息块、终态单调与跃迁流不变式属性测试。"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from hypothesis import given, settings
from hypothesis import strategies as st

from tidaltolabs.agent_protocol import (
    ALLOWED_EVENTS,
    ALLOWED_TRANSITIONS,
    FINISH_REASONS,
    TASK_STATUSES,
    TERMINAL_TASK_STATUSES,
    TERMINAL_TURN_PHASES,
    TOOL_RESULT_KINDS,
    TURN_PHASES,
    ArtifactRefBlock,
    CanonicalMessage,
    ImageBlock,
    TextBlock,
    ThinkingBlock,
    ToolCallBlock,
    ToolResultBlock,
    TurnFrameAccumulator,
    TurnPhase,
    build_sse_frame,
    format_sse_frame,
    merge_task_record,
    parse_sse_frame,
)
from tidaltolabs.agent_protocol.events import _format_iso_datetime

_SAFE_TEXT = st.text(min_size=0, max_size=40)
_NON_EMPTY_ID = st.text(
    alphabet=st.characters(whitelist_categories=("Ll", "Lu", "Nd"), whitelist_characters="_-"),
    min_size=1,
    max_size=16,
)
_JSON_PRIMITIVE = st.one_of(
    st.none(),
    st.booleans(),
    st.integers(min_value=-10_000, max_value=10_000),
    st.floats(allow_nan=False, allow_infinity=False, width=32),
    st.text(max_size=24),
)
_JSON_DICT = st.dictionaries(_NON_EMPTY_ID, _JSON_PRIMITIVE, max_size=4)
_NON_TERMINAL_PHASE = st.sampled_from([p for p in TURN_PHASES if p not in TERMINAL_TURN_PHASES])


def _valid_event_payload_strategy(event_name: str) -> st.SearchStrategy[dict[str, Any]]:
    """为指定 SSE v1 事件生成合法且可直接用于线缆往返的 camelCase 负载字典。"""
    seq = st.integers(min_value=1, max_value=10_000)
    if event_name == "run_started":
        return st.fixed_dictionaries(
            {"seq": seq, "runId": _NON_EMPTY_ID, "conversationUid": _NON_EMPTY_ID, "mode": _NON_EMPTY_ID},
            optional={"resumedFromSeq": st.integers(min_value=0, max_value=50)},
        )
    if event_name == "thinking_delta":
        return st.fixed_dictionaries(
            {"seq": seq, "delta": _SAFE_TEXT},
            optional={
                "stepId": _NON_EMPTY_ID,
                "elapsedMs": st.integers(min_value=0, max_value=10_000),
                "done": st.booleans(),
                "signature": _SAFE_TEXT,
            },
        )
    if event_name == "content_delta":
        return st.fixed_dictionaries({"seq": seq, "delta": _SAFE_TEXT})
    if event_name == "content_reset":
        return st.fixed_dictionaries({"seq": seq}, optional={"reason": _SAFE_TEXT})
    if event_name == "context_compacted":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "beforeTokens": st.integers(min_value=0, max_value=100_000),
                "afterTokens": st.integers(min_value=0, max_value=100_000),
                "keptMessages": st.integers(min_value=0, max_value=100),
            }
        )
    if event_name == "step_start":
        return st.fixed_dictionaries(
            {"seq": seq, "stepId": _NON_EMPTY_ID, "toolName": _NON_EMPTY_ID, "title": _NON_EMPTY_ID},
            optional={
                "stepIndex": st.integers(min_value=0, max_value=20),
                "phase": _SAFE_TEXT,
                "category": _SAFE_TEXT,
                "hidden": st.booleans(),
                "isMeta": st.booleans(),
            },
        )
    if event_name == "step_retry":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "stepId": _NON_EMPTY_ID,
                "attempt": st.integers(min_value=1, max_value=5),
                "maxAttempts": st.integers(min_value=1, max_value=5),
                "reasonCode": _NON_EMPTY_ID,
                "reasonText": _SAFE_TEXT,
                "fixHint": _SAFE_TEXT,
            }
        )
    if event_name == "step_end":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "stepId": _NON_EMPTY_ID,
                "status": st.sampled_from(["ok", "error", "cached", "blocked", "warn"]),
                "latencyMs": st.integers(min_value=0, max_value=60_000),
            },
            optional={"summary": _SAFE_TEXT, "ok": st.booleans(), "masked": st.booleans(), "resultSummary": _JSON_DICT},
        )
    if event_name == "subagent_step":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "parentStepId": _NON_EMPTY_ID,
                "subagentId": _NON_EMPTY_ID,
                "subagentTitle": _NON_EMPTY_ID,
                "stepId": _NON_EMPTY_ID,
                "status": st.sampled_from(["running", "ok", "error", "cached", "blocked", "warn"]),
                "title": _NON_EMPTY_ID,
            },
            optional={"latencyMs": st.integers(min_value=0, max_value=10_000), "ok": st.booleans()},
        )
    if event_name == "chart":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "chartId": _NON_EMPTY_ID,
                "chartType": _NON_EMPTY_ID,
                "title": _SAFE_TEXT,
                "option": _JSON_DICT,
            },
            optional={"diagramCode": _SAFE_TEXT},
        )
    if event_name == "custom_artifact":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "artifactId": _NON_EMPTY_ID,
                "artifactType": _NON_EMPTY_ID,
                "title": _SAFE_TEXT,
                "mode": st.sampled_from(["replace", "merge", "append"]),
                "data": _JSON_DICT,
                "metadata": _JSON_DICT,
            }
        )
    if event_name == "evidence_table":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "tableId": _NON_EMPTY_ID,
                "title": _SAFE_TEXT,
                "columns": st.lists(_SAFE_TEXT, max_size=3),
                "rows": st.lists(st.lists(_JSON_PRIMITIVE, max_size=3), max_size=3),
                "totalRows": st.integers(min_value=0, max_value=100),
                "truncated": st.booleans(),
                "maskedColumns": st.lists(_SAFE_TEXT, max_size=2),
                "metadata": _JSON_DICT,
            }
        )
    if event_name == "evidence_meta":
        return st.fixed_dictionaries(
            {"seq": seq, "citations": st.lists(_JSON_DICT, max_size=2), "metadata": _JSON_DICT}
        )
    if event_name == "hitl_request":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "requestId": _NON_EMPTY_ID,
                "kind": st.sampled_from(["clarification", "disambiguation", "approval", "form"]),
                "prompt": _SAFE_TEXT,
                "options": st.lists(
                    st.fixed_dictionaries({"id": _NON_EMPTY_ID, "label": _SAFE_TEXT, "metadata": _JSON_DICT}),
                    max_size=2,
                ),
                "allowCustomInput": st.booleans(),
                "multiSelect": st.booleans(),
                "metadata": _JSON_DICT,
            }
        )
    if event_name == "async_task_created":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "taskUid": _NON_EMPTY_ID,
                "taskType": _NON_EMPTY_ID,
                "title": _SAFE_TEXT,
                "status": st.sampled_from(TASK_STATUSES),
                "summaryPayload": _JSON_DICT,
            }
        )
    if event_name == "async_task_updated":
        return st.fixed_dictionaries(
            {"seq": seq, "taskUid": _NON_EMPTY_ID, "status": st.sampled_from(TASK_STATUSES)},
            optional={
                "stage": _SAFE_TEXT,
                "progressPct": st.integers(min_value=0, max_value=100),
                "errorMessage": _SAFE_TEXT,
            },
        )
    if event_name == "phase_changed":
        return st.sampled_from([p for p in TURN_PHASES if ALLOWED_TRANSITIONS[p]]).flatmap(
            lambda src: st.fixed_dictionaries(
                {
                    "seq": seq,
                    "fromPhase": st.just(src),
                    "toPhase": st.sampled_from(sorted(ALLOWED_TRANSITIONS[src])),
                    "step": st.integers(min_value=0, max_value=10),
                    "reason": _SAFE_TEXT,
                    "isSubagent": st.booleans(),
                    "metadata": _JSON_DICT,
                }
            )
        )
    if event_name == "done":
        return st.fixed_dictionaries(
            {
                "seq": seq,
                "finishReason": st.sampled_from(FINISH_REASONS),
                "usage": st.fixed_dictionaries(
                    {},
                    optional={
                        "promptTokens": st.integers(min_value=0, max_value=10_000),
                        "completionTokens": st.integers(min_value=0, max_value=10_000),
                        "totalTokens": st.integers(min_value=0, max_value=20_000),
                        "cachedTokens": st.integers(min_value=0, max_value=10_000),
                        "reasoningTokens": st.integers(min_value=0, max_value=10_000),
                    },
                ),
            },
            optional={"reasonDetail": _SAFE_TEXT, "totalMs": st.integers(min_value=0, max_value=60_000)},
        )
    if event_name == "error":
        return st.fixed_dictionaries(
            {"seq": seq, "errorCode": _NON_EMPTY_ID, "message": _SAFE_TEXT, "retryable": st.booleans()}
        )
    raise AssertionError(f"未覆盖的事件类型: {event_name}")


_ANY_EVENT_FRAME = st.sampled_from(sorted(ALLOWED_EVENTS)).flatmap(
    lambda name: _valid_event_payload_strategy(name).map(lambda payload: (name, payload))
)

_CONTENT_BLOCK_STRATEGY = st.one_of(
    st.builds(TextBlock, text=_SAFE_TEXT),
    st.builds(ThinkingBlock, thinking=_SAFE_TEXT, signature=st.one_of(st.none(), _SAFE_TEXT)),
    st.builds(
        ToolCallBlock,
        call_id=_NON_EMPTY_ID,
        name=_NON_EMPTY_ID,
        arguments=_JSON_DICT,
        signature=st.one_of(st.none(), _SAFE_TEXT),
    ),
    st.builds(
        ToolResultBlock,
        call_id=_NON_EMPTY_ID,
        name=_NON_EMPTY_ID,
        content=_SAFE_TEXT,
        is_error=st.booleans(),
        result_kind=st.one_of(st.none(), st.sampled_from(TOOL_RESULT_KINDS)),
    ),
    st.builds(
        ImageBlock,
        url=st.one_of(st.none(), _SAFE_TEXT),
        base64=st.one_of(st.none(), _SAFE_TEXT),
        mime_type=st.sampled_from(["image/png", "image/jpeg", "image/webp"]),
    ),
    st.builds(
        ArtifactRefBlock,
        task_uid=_NON_EMPTY_ID,
        task_type=_NON_EMPTY_ID,
        title=_SAFE_TEXT,
        status=st.sampled_from(TASK_STATUSES),
    ),
)


@st.composite
def _legal_phase_walk(draw: st.DrawFn) -> list[tuple[TurnPhase, TurnPhase, int]]:
    """从 ingress 出发随机生成一条严格合法的阶段跃迁路径。"""
    current: TurnPhase = "ingress"
    path: list[tuple[TurnPhase, TurnPhase, int]] = []
    max_hops = draw(st.integers(min_value=1, max_value=8))
    for step in range(max_hops):
        choices = sorted(ALLOWED_TRANSITIONS[current])
        if not choices:
            break
        nxt = draw(st.sampled_from(choices))
        path.append((current, nxt, step))
        current = nxt
        if current in TERMINAL_TURN_PHASES:
            break
    return path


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


@settings(max_examples=120)
@given(item=_ANY_EVENT_FRAME)
def test_all_19_events_sse_roundtrip(item: tuple[str, dict[str, Any]]) -> None:
    """全 19 类 SSE v1 事件随机合法帧经 format -> parse -> to_sse -> parse 均应无损稳定。"""
    event_name, payload = item
    raw_once = format_sse_frame(event_name, payload)
    frame_once = parse_sse_frame(raw_once)
    assert frame_once.event == event_name
    assert frame_once.seq == payload["seq"]
    raw_twice = frame_once.to_sse()
    frame_twice = parse_sse_frame(raw_twice)
    assert frame_twice.event == frame_once.event
    assert frame_twice.seq == frame_once.seq
    assert frame_twice.payload.model_dump(mode="python", by_alias=True, exclude_none=True) == (
        frame_once.payload.model_dump(mode="python", by_alias=True, exclude_none=True)
    )


@settings(max_examples=80)
@given(
    msg_id=st.one_of(st.none(), _NON_EMPTY_ID),
    role=st.sampled_from(["system", "user", "assistant", "tool"]),
    blocks=st.lists(_CONTENT_BLOCK_STRATEGY, min_size=0, max_size=8),
    metadata=_JSON_DICT,
)
def test_canonical_message_and_six_blocks_roundtrip(
    msg_id: str | None,
    role: str,
    blocks: list[Any],
    metadata: dict[str, Any],
) -> None:
    """CanonicalMessage 与全部 6 种 ContentBlock（含 ToolResultBlock.result_kind）往返必须无损且缺省省略键。"""
    msg = CanonicalMessage(id=msg_id, role=role, blocks=blocks, metadata=metadata)  # type: ignore[arg-type]
    dumped = msg.model_dump(mode="python", by_alias=True, exclude_none=True)
    for block, dumped_block in zip(blocks, dumped["blocks"], strict=True):
        if isinstance(block, ToolResultBlock):
            if block.result_kind is None:
                assert "resultKind" not in dumped_block
            else:
                assert dumped_block["resultKind"] == block.result_kind
    restored = CanonicalMessage.model_validate(dumped)
    assert restored == msg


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


@settings(max_examples=80)
@given(
    walk=_legal_phase_walk(),
    noise_phase=_NON_TERMINAL_PHASE,
    error_before_done=st.booleans(),
    finish_reason=st.sampled_from(FINISH_REASONS),
)
def test_accumulator_random_legal_transition_stream_invariants(
    walk: list[tuple[str, str, int]],
    noise_phase: str,
    error_before_done: bool,
    finish_reason: str,
) -> None:
    """随机合法跃迁流经严格模式 TurnFrameAccumulator 消费后须满足连续性、终态不可逆与无分裂不变式。"""
    acc = TurnFrameAccumulator(strict_transitions=True)
    seq = 1
    acc.apply(build_sse_frame(seq, "run_started", {"runId": "r_walk", "conversationUid": "c_walk", "mode": "default"}))
    seq += 1

    for src, dst, step in walk:
        acc.apply(
            build_sse_frame(
                seq,
                "phase_changed",
                {"fromPhase": src, "toPhase": dst, "step": step, "reason": "walk"},
            )
        )
        seq += 1

    expected_phase = walk[-1][1]
    if expected_phase in TERMINAL_TURN_PHASES:
        # 终态后迟到 phase_changed（含子代理外层）不得改变 phase 与 transitions
        snap_before = acc.to_snapshot()
        acc.apply(
            build_sse_frame(seq, "phase_changed", {"fromPhase": expected_phase, "toPhase": noise_phase, "step": 99})
        )
        seq += 1
        snap_after_noise = acc.to_snapshot()
        assert snap_after_noise.phase == expected_phase
        assert snap_after_noise.transitions == snap_before.transitions

        if expected_phase != "failed" and error_before_done:
            acc.apply(build_sse_frame(seq, "step_start", {"stepId": "ignored", "toolName": "t", "title": "t"}))
            seq += 1
            acc.apply(build_sse_frame(seq, "error", {"errorCode": "LATE", "message": "late", "retryable": False}))
            seq += 1
            acc.apply(build_sse_frame(seq, "done", {"finishReason": finish_reason, "usage": {"reasoningTokens": 7}}))
            snap_end = acc.to_snapshot()
            assert snap_end.phase == expected_phase
            assert snap_end.finish_reason == finish_reason
            assert snap_end.usage == {"reasoningTokens": 7}
            assert snap_end.error is None
        else:
            acc.apply(build_sse_frame(seq, "done", {"finishReason": finish_reason, "usage": {}}))
            snap_end = acc.to_snapshot()
            assert snap_end.phase == expected_phase
    else:
        acc.apply(build_sse_frame(seq, "done", {"finishReason": finish_reason, "usage": {}}))
        snap_end = acc.to_snapshot()
        expected_map = {
            "circuit_breaker": ("failed", "error"),
            "cancelled": ("cancelled", "cancelled"),
            "hitl_paused": ("parked_hitl", "awaiting_hitl"),
            "disambiguation_required": ("parked_hitl", "awaiting_hitl"),
            "refused": ("done", "refused"),
        }
        exp_p, exp_s = expected_map.get(finish_reason, ("done", "completed"))
        assert (snap_end.phase, snap_end.status) == (exp_p, exp_s)

    # 跃迁记录链路连续性不变式
    transitions = acc.to_snapshot().transitions
    assert len(transitions) == len(walk)
    for idx, tr in enumerate(transitions):
        assert tr.from_phase == walk[idx][0]
        assert tr.to_phase == walk[idx][1]
        if idx > 0:
            assert tr.from_phase == transitions[idx - 1].to_phase
