"""v1.3 M44a 专项测试：Checkpoint 溯源三字段（runtimeKey / checkpointId / checkpointSha）。

覆盖：
1. C85 零 diff：未传三字段或显式传 None 时，`exclude_none=True` 与 SSE 线缆输出与 v1.2.0 黄金夹具字节级一致。
2. 模型与线缆往返：RunStartedPayload / DonePayload / DecisionTelemetry / TurnSnapshot / TurnAuditRecord。
3. 线缆安全校验：拒收 snake_case 与非字符串类型。
4. TurnFrameAccumulator Pin-on-Ingress 穿透、telemetry 补空与防覆写不变式。
5. Hypothesis 属性测试。
"""

from __future__ import annotations

import json
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from pydantic import ValidationError

from tidaltolabs.agent_protocol import (
    AsyncTaskRecord,
    DecisionTelemetry,
    DonePayload,
    ProtocolValidationError,
    RunStartedPayload,
    TurnAuditRecord,
    TurnFrameAccumulator,
    TurnSnapshot,
    build_sse_frame,
    format_sse_frame,
    load_golden_fixtures,
    load_sse_golden_cases,
    merge_task_record,
    parse_sse_frame,
)

_PROVENANCE_CAMEL_KEYS = ("runtimeKey", "checkpointId", "checkpointSha")
_OPT_STR = st.one_of(st.none(), st.text(min_size=0, max_size=64))


def test_c85_golden_fixtures_zero_diff_when_omitted() -> None:
    """硬红线 C85：未传溯源三字段时，全部 v1.2.0 黄金夹具序列化必须字节级零 diff 且不输出三键。"""
    # 1. sse-events.json 全量合法帧往返且不泄露新字段键
    for case in load_sse_golden_cases():
        if not case["expectValid"]:
            continue
        frame = parse_sse_frame(case["frame"])
        dumped = frame.payload.model_dump(mode="python", by_alias=True, exclude_none=True)
        for key in _PROVENANCE_CAMEL_KEYS:
            assert key not in dumped, f"SSE 用例 {case['id']} 意外输出键 {key}"

    # 2. turn-snapshots.json 全量快照字节级零 diff
    snap_fx = load_golden_fixtures("turn-snapshots")
    for case in snap_fx["cases"]:
        acc = TurnFrameAccumulator()
        for fr in case["frames"]:
            raw = format_sse_frame(fr["event"], fr["payload"])
            acc.apply(parse_sse_frame(raw))
        actual = acc.to_snapshot().model_dump(mode="python", by_alias=True, exclude_none=True)
        expected = case["expectedSnapshot"]
        assert json.dumps(actual, sort_keys=True, ensure_ascii=False) == json.dumps(
            expected, sort_keys=True, ensure_ascii=False
        )
        for key in _PROVENANCE_CAMEL_KEYS:
            assert key not in actual

    # 3. 各模型缺省构造 exclude_none=True 均不含三键
    models: tuple[Any, ...] = (
        RunStartedPayload(seq=1, run_id="r1", conversation_uid="c1", mode="default"),
        DonePayload(seq=2, finish_reason="stop", usage={}),
        DecisionTelemetry(),
        AsyncTaskRecord(task_uid="t1", task_type="async_job", title="作业", status="queued"),
        TurnSnapshot(run_id="r1", conversation_uid="c1"),
        TurnAuditRecord(run_id="r1", conversation_uid="c1", user_id="u1"),
    )
    for model in models:
        dumped = model.model_dump(mode="python", by_alias=True, exclude_none=True)
        for key in _PROVENANCE_CAMEL_KEYS:
            assert key not in dumped


def test_provenance_wire_roundtrip_and_validation() -> None:
    """传入三字段时应无损往返，并拒绝 snake_case 与非字符串输入。"""
    rk = "bigdata-data"
    cid = "ckpt_20261229_001"
    csha = "a" * 64

    # run_started 线缆往返
    rs_wire = format_sse_frame(
        "run_started",
        {
            "seq": 1,
            "runId": "r_p1",
            "conversationUid": "c_p1",
            "mode": "default",
            "runtimeKey": rk,
            "checkpointId": cid,
            "checkpointSha": csha,
        },
    )
    rs_frame = parse_sse_frame(rs_wire)
    assert isinstance(rs_frame.payload, RunStartedPayload)
    assert rs_frame.payload.runtime_key == rk
    assert rs_frame.payload.checkpoint_id == cid
    assert rs_frame.payload.checkpoint_sha == csha
    assert parse_sse_frame(rs_frame.to_sse()).payload == rs_frame.payload

    # done 线缆往返（显式 null 应在 exclude_none 下省略）
    done_wire = format_sse_frame(
        "done",
        {
            "seq": 2,
            "finishReason": "stop",
            "usage": {},
            "runtimeKey": rk,
            "checkpointId": None,
            "checkpointSha": csha,
        },
    )
    assert '"checkpointId"' not in done_wire
    done_frame = parse_sse_frame(done_wire)
    assert isinstance(done_frame.payload, DonePayload)
    assert done_frame.payload.runtime_key == rk
    assert done_frame.payload.checkpoint_id is None
    assert done_frame.payload.checkpoint_sha == csha

    # DecisionTelemetry / TurnSnapshot / TurnAuditRecord 往返
    tel = DecisionTelemetry(runtime_key=rk, checkpoint_id=cid, checkpoint_sha=csha)
    tel_dumped = tel.model_dump(by_alias=True, exclude_none=True)
    assert tel_dumped["runtimeKey"] == rk
    assert tel_dumped["checkpointId"] == cid
    assert tel_dumped["checkpointSha"] == csha
    assert DecisionTelemetry.model_validate(tel_dumped) == tel

    snap = TurnSnapshot(run_id="r_p1", conversation_uid="c_p1", runtime_key=rk, checkpoint_id=cid, checkpoint_sha=csha)
    snap_dumped = snap.model_dump(by_alias=True, exclude_none=True)
    assert snap_dumped["runtimeKey"] == rk
    assert snap_dumped["checkpointId"] == cid
    assert snap_dumped["checkpointSha"] == csha
    assert TurnSnapshot.model_validate(snap_dumped) == snap

    audit = TurnAuditRecord(
        run_id="r_p1",
        conversation_uid="c_p1",
        user_id="u1",
        runtime_key=rk,
        checkpoint_id=cid,
        checkpoint_sha=csha,
    )
    audit_dumped = audit.model_dump(by_alias=True, exclude_none=True)
    assert audit_dumped["runtimeKey"] == rk
    assert audit_dumped["checkpointId"] == cid
    assert audit_dumped["checkpointSha"] == csha
    assert TurnAuditRecord.model_validate(audit_dumped) == audit

    # AsyncTaskRecord 缺省/显式 None 省略、camelCase 往返与 merge_task_record 防覆写
    task_legacy = AsyncTaskRecord(
        task_uid="tsk_legacy",
        task_type="deep_report",
        title="存量报告",
        status="queued",
        runtime_key=None,
        checkpoint_id=None,
        checkpoint_sha=None,
    )
    task_legacy_dumped = task_legacy.model_dump(by_alias=True, exclude_none=True)
    for key in _PROVENANCE_CAMEL_KEYS:
        assert key not in task_legacy_dumped
    assert AsyncTaskRecord.model_validate(task_legacy_dumped) == task_legacy

    task = AsyncTaskRecord(
        task_uid="tsk_p1",
        task_type="deep_report",
        title="溯源报告",
        status="queued",
        runtime_key=rk,
        checkpoint_id=cid,
        checkpoint_sha=csha,
    )
    task_dumped = task.model_dump(by_alias=True, exclude_none=True)
    assert task_dumped["runtimeKey"] == rk
    assert task_dumped["checkpointId"] == cid
    assert task_dumped["checkpointSha"] == csha
    assert AsyncTaskRecord.model_validate(task_dumped) == task

    # merge_task_record：常规更新保留且防覆写、补空生效、终态异态冻结
    task_empty = merge_task_record(
        None,
        {"taskUid": "tsk_m1", "taskType": "deep_report", "title": "合并任务", "status": "queued"},
    )
    task_empty_dumped = task_empty.model_dump(by_alias=True, exclude_none=True)
    for key in _PROVENANCE_CAMEL_KEYS:
        assert key not in task_empty_dumped

    task_pinned = merge_task_record(
        task_empty,
        {"taskUid": "tsk_m1", "status": "running", "runtimeKey": rk, "checkpointId": cid},
    )
    assert (task_pinned.runtime_key, task_pinned.checkpoint_id, task_pinned.checkpoint_sha) == (rk, cid, None)

    task_updated = merge_task_record(
        task_pinned,
        {
            "taskUid": "tsk_m1",
            "status": "succeeded",
            "runtimeKey": "rt_evil",
            "checkpointId": "ckpt_evil",
            "checkpointSha": csha,
        },
    )
    assert (task_updated.runtime_key, task_updated.checkpoint_id, task_updated.checkpoint_sha) == (rk, cid, csha)

    task_late = merge_task_record(
        task_updated,
        {
            "taskUid": "tsk_m1",
            "status": "running",
            "runtimeKey": "rt_late",
            "checkpointId": "ckpt_late",
            "checkpointSha": "c" * 64,
        },
    )
    assert task_late.status == "succeeded"
    assert (task_late.runtime_key, task_late.checkpoint_id, task_late.checkpoint_sha) == (rk, cid, csha)

    # 非法类型拦截
    for bad_val in (123, True, ["a"], {"k": "v"}):
        with pytest.raises(ValidationError):
            AsyncTaskRecord(
                task_uid="tsk_bad",
                task_type="deep_report",
                title="坏类型",
                status="queued",
                checkpoint_id=bad_val,  # type: ignore[arg-type]
            )
        with pytest.raises(ProtocolValidationError) as exc_task:
            merge_task_record(
                None,
                {"taskUid": "tsk_bad", "status": "queued", "checkpointId": bad_val},
            )
        assert exc_task.value.error_code == "INVALID_JSON_PAYLOAD"

    # 线缆帧严禁 snake_case
    for snake_key in ("runtime_key", "checkpoint_id", "checkpoint_sha"):
        with pytest.raises(ProtocolValidationError) as exc_rs:
            format_sse_frame(
                "run_started",
                {"seq": 1, "runId": "r1", "conversationUid": "c1", "mode": "default", snake_key: "v"},
            )
        assert exc_rs.value.error_code == "INVALID_JSON_PAYLOAD"
        with pytest.raises(ProtocolValidationError) as exc_dn:
            format_sse_frame("done", {"seq": 2, "finishReason": "stop", "usage": {}, snake_key: "v"})
        assert exc_dn.value.error_code == "INVALID_JSON_PAYLOAD"

    # 严禁非字符串值
    for bad_val in (123, True, ["a"], {"k": "v"}):
        with pytest.raises(ProtocolValidationError):
            format_sse_frame(
                "run_started",
                {"seq": 1, "runId": "r1", "conversationUid": "c1", "mode": "default", "checkpointId": bad_val},
            )
        with pytest.raises(ValidationError):
            TurnSnapshot(run_id="r1", checkpoint_id=bad_val)  # type: ignore[arg-type]


def test_accumulator_pin_on_ingress_and_backfill() -> None:
    """核验 TurnFrameAccumulator 贯穿溯源字段、telemetry 补空及 Pin-on-Ingress 防覆写语义。"""
    # 场景 1：构造参数锁定后，run_started 与 done 均不得覆写
    acc_pinned = TurnFrameAccumulator(
        runtime_key="rt_init",
        checkpoint_id="ckpt_init",
        checkpoint_sha="sha_init",
    )
    acc_pinned.apply(
        build_sse_frame(
            1,
            "run_started",
            {
                "runId": "r1",
                "conversationUid": "c1",
                "mode": "default",
                "runtimeKey": "rt_new",
                "checkpointId": "ckpt_new",
                "checkpointSha": "sha_new",
            },
        )
    )
    acc_pinned.apply(
        build_sse_frame(
            2,
            "done",
            {
                "finishReason": "stop",
                "usage": {},
                "runtimeKey": "rt_done",
                "checkpointId": "ckpt_done",
                "checkpointSha": "sha_done",
                "telemetry": {"runtimeKey": "rt_tel", "checkpointId": "ckpt_tel", "checkpointSha": "sha_tel"},
            },
        )
    )
    snap_pinned = acc_pinned.to_snapshot()
    assert (snap_pinned.runtime_key, snap_pinned.checkpoint_id, snap_pinned.checkpoint_sha) == (
        "rt_init",
        "ckpt_init",
        "sha_init",
    )

    # 场景 2：run_started 传入三字段，done 携带不同值不得覆写
    acc_rs = TurnFrameAccumulator()
    acc_rs.apply(
        build_sse_frame(
            1,
            "run_started",
            {
                "runId": "r2",
                "conversationUid": "c2",
                "mode": "default",
                "runtimeKey": "rt_rs",
                "checkpointId": "ckpt_rs",
                "checkpointSha": "sha_rs",
            },
        )
    )
    acc_rs.apply(
        build_sse_frame(
            2,
            "done",
            {
                "finishReason": "stop",
                "usage": {},
                "runtimeKey": "rt_evil",
                "checkpointId": "ckpt_evil",
                "checkpointSha": "sha_evil",
            },
        )
    )
    snap_rs = acc_rs.to_snapshot()
    assert (snap_rs.runtime_key, snap_rs.checkpoint_id, snap_rs.checkpoint_sha) == (
        "rt_rs",
        "ckpt_rs",
        "sha_rs",
    )

    # 场景 3：run_started 未传，done 顶层缺省时从 done.telemetry 补空（忽略非字符串污染值）
    acc_tel = TurnFrameAccumulator()
    acc_tel.apply(build_sse_frame(1, "run_started", {"runId": "r3", "conversationUid": "c3", "mode": "default"}))
    acc_tel.apply(
        build_sse_frame(
            2,
            "done",
            {
                "finishReason": "stop",
                "usage": {},
                "checkpointId": "ckpt_top",
                "telemetry": {
                    "runtimeKey": "rt_from_tel",
                    "checkpointId": "ckpt_from_tel_ignored",
                    "checkpointSha": 9999,
                },
            },
        )
    )
    snap_tel = acc_tel.to_snapshot()
    assert snap_tel.runtime_key == "rt_from_tel"
    assert snap_tel.checkpoint_id == "ckpt_top"
    assert snap_tel.checkpoint_sha is None

    # 场景 4：parked_hitl 终态后迟到 done 仅补空未锁定字段
    acc_hitl = TurnFrameAccumulator()
    acc_hitl.apply(
        build_sse_frame(
            1,
            "run_started",
            {"runId": "r4", "conversationUid": "c4", "mode": "default", "runtimeKey": "rt_h"},
        )
    )
    acc_hitl.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "route"}))
    acc_hitl.apply(build_sse_frame(3, "phase_changed", {"fromPhase": "route", "toPhase": "parked_hitl"}))
    acc_hitl.apply(
        build_sse_frame(
            4,
            "done",
            {
                "finishReason": "hitl_paused",
                "usage": {},
                "runtimeKey": "rt_should_not_override",
                "checkpointId": "ckpt_h",
                "checkpointSha": "sha_h",
            },
        )
    )
    snap_hitl = acc_hitl.to_snapshot()
    assert snap_hitl.runtime_key == "rt_h"
    assert snap_hitl.checkpoint_id == "ckpt_h"
    assert snap_hitl.checkpoint_sha == "sha_h"


@settings(max_examples=80)
@given(
    rk=_OPT_STR,
    cid=_OPT_STR,
    csha=_OPT_STR,
    fallback_rk=_OPT_STR,
    fallback_cid=_OPT_STR,
    fallback_csha=_OPT_STR,
)
def test_property_provenance_roundtrip_and_pinning(
    rk: str | None,
    cid: str | None,
    csha: str | None,
    fallback_rk: str | None,
    fallback_cid: str | None,
    fallback_csha: str | None,
) -> None:
    """属性测试：任意可选三字段组合满足缺省省略、往返无损与 Pin-on-Ingress 不覆写。"""
    rs_payload: dict[str, Any] = {
        "seq": 1,
        "runId": "r_prop",
        "conversationUid": "c_prop",
        "mode": "default",
        "runtimeKey": rk,
        "checkpointId": cid,
        "checkpointSha": csha,
    }
    rs_wire = format_sse_frame("run_started", rs_payload)
    rs_frame = parse_sse_frame(rs_wire)
    rs_dumped = rs_frame.payload.model_dump(mode="python", by_alias=True, exclude_none=True)
    for k, v in (("runtimeKey", rk), ("checkpointId", cid), ("checkpointSha", csha)):
        if v is None:
            assert k not in rs_dumped
        else:
            assert rs_dumped[k] == v

    done_payload: dict[str, Any] = {
        "seq": 2,
        "finishReason": "stop",
        "usage": {},
        "runtimeKey": fallback_rk,
        "checkpointId": fallback_cid,
        "checkpointSha": fallback_csha,
    }
    done_frame = parse_sse_frame(format_sse_frame("done", done_payload))

    acc = TurnFrameAccumulator()
    acc.apply(rs_frame)
    acc.apply(done_frame)
    snap = acc.to_snapshot()
    snap_dumped = snap.model_dump(mode="python", by_alias=True, exclude_none=True)

    exp_rk = rk if rk is not None else fallback_rk
    exp_cid = cid if cid is not None else fallback_cid
    exp_csha = csha if csha is not None else fallback_csha
    assert snap.runtime_key == exp_rk
    assert snap.checkpoint_id == exp_cid
    assert snap.checkpoint_sha == exp_csha

    for k, v in (("runtimeKey", exp_rk), ("checkpointId", exp_cid), ("checkpointSha", exp_csha)):
        if v is None:
            assert k not in snap_dumped
        else:
            assert snap_dumped[k] == v

    assert TurnSnapshot.model_validate(snap_dumped) == snap
