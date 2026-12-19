"""流式与历史落库同构的单轮状态快照（TurnSnapshot）及帧聚合器（TurnFrameAccumulator）。"""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any, Literal

from pydantic import Field

from tidaltolabs.agent_protocol.errors import InvalidTransitionError
from tidaltolabs.agent_protocol.events import (
    AsyncTaskCreatedPayload,
    AsyncTaskUpdatedPayload,
    ChartArtifactPayload,
    ContentDeltaPayload,
    ContentResetPayload,
    ContextCompactedPayload,
    CustomArtifactPayload,
    DonePayload,
    ErrorPayload,
    EvidenceMetaPayload,
    EvidenceTablePayload,
    HitlRequestEventPayload,
    PhaseChangedPayload,
    RunStartedPayload,
    SseEventFrame,
    StepEndPayload,
    StepRetryPayload,
    StepStartPayload,
    SubagentStepPayload,
    ThinkingDeltaPayload,
    _json_default,
)
from tidaltolabs.agent_protocol.messages import PersistedProtocolModel
from tidaltolabs.agent_protocol.phases import (
    TERMINAL_TURN_PHASES,
    TurnPhase,
    is_allowed_transition,
)
from tidaltolabs.agent_protocol.placeholders import (
    strip_dangling_artifact_placeholders,
    strip_dangling_chart_placeholders,
)
from tidaltolabs.agent_protocol.tasks import (
    AsyncTaskRecord,
    HitlRequestPayload,
    merge_task_record,
)

__all__ = [
    "CustomArtifactRecord",
    "SnapshotStepRecord",
    "SnapshotStepRetryRecord",
    "SnapshotSubagentStepRecord",
    "TransitionRecord",
    "TurnFrameAccumulator",
    "TurnPhase",
    "TurnSnapshot",
    "TurnSnapshotStatus",
]

TurnSnapshotStatus = Literal[
    "idle",
    "streaming",
    "awaiting_hitl",
    "completed",
    "cancelled",
    "refused",
    "error",
]


class TransitionRecord(PersistedProtocolModel):
    """水平触发状态机跃迁标准记录（供 TurnSnapshot、审计与评测追踪通用）。"""

    from_phase: TurnPhase
    to_phase: TurnPhase
    step: int = Field(default=0, ge=0)
    reason: str = ""
    timestamp_ms: int | None = Field(default=None, ge=0)
    metadata: dict[str, Any] = Field(default_factory=dict)


class SnapshotSubagentStepRecord(PersistedProtocolModel):
    """快照内嵌的子代理执行步骤记录（支持 Depth=0/1 同构展示字段）。"""

    step_id: str
    subagent_id: str
    subagent_title: str
    title: str
    status: Literal["running", "ok", "error", "cached", "blocked", "warn"]
    step_index: int | None = Field(default=None, ge=0)
    phase: str | None = None
    category: str | None = None
    summary: str | None = None
    tool_name: str | None = None
    latency_ms: int | None = Field(default=None, ge=0)
    ok: bool | None = None
    error_code: str | None = None
    args_summary: dict[str, Any] | None = None
    result_summary: dict[str, Any] | None = None


class SnapshotStepRetryRecord(PersistedProtocolModel):
    """快照内嵌的工具或护栏自愈重试记录。"""

    attempt: int = Field(ge=1)
    max_attempts: int = Field(ge=1)
    reason_code: str
    reason_text: str = ""
    fix_hint: str = ""


class SnapshotStepRecord(PersistedProtocolModel):
    """快照内嵌的主循环步骤卡片记录。"""

    step_id: str
    tool_name: str
    title: str
    stage: str | None = None
    step_index: int | None = None
    phase: str | None = None
    category: str | None = None
    tool_call_id: str | None = None
    parent_step_id: str | None = None
    subagent_id: str | None = None
    subagent_title: str | None = None
    status: Literal["running", "ok", "error", "cached", "blocked", "warn"] = "ok"
    latency_ms: int = 0
    ok: bool | None = None
    summary: str | None = None
    error_code: str | None = None
    args_summary: dict[str, Any] | None = None
    result_summary: dict[str, Any] | None = None
    masked: bool = False
    hidden: bool = False
    is_meta: bool = False
    retries: list[SnapshotStepRetryRecord] = Field(default_factory=list)
    subagent_steps: list[SnapshotSubagentStepRecord] = Field(default_factory=list)


class CustomArtifactRecord(PersistedProtocolModel):
    """持久化或流式汇总后的开放自定义交付物记录。"""

    artifact_id: str
    artifact_type: str
    title: str = ""
    data: dict[str, Any] = Field(default_factory=dict)
    schema_version: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class TurnSnapshot(PersistedProtocolModel):
    """流式态与历史回放态 100% 同构的单轮对话完整快照。"""

    run_id: str = ""
    conversation_uid: str = ""
    mode: str = "default"
    status: TurnSnapshotStatus = "completed"
    finish_reason: str | None = None
    reason_detail: str | None = None
    thinking_text: str = ""
    thinking_elapsed_ms: int = 0
    content: str = ""
    clean_content: str = ""
    steps: list[SnapshotStepRecord] = Field(default_factory=list)
    charts: list[dict[str, Any]] = Field(default_factory=list)
    custom_artifacts: list[CustomArtifactRecord] = Field(default_factory=list)
    evidence_tables: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    evidence_meta: dict[str, Any] = Field(default_factory=dict)
    context_compacted: dict[str, Any] | None = None
    pending_hitl: HitlRequestPayload | None = None
    tasks: list[AsyncTaskRecord] = Field(default_factory=list)
    usage: dict[str, Any] = Field(default_factory=dict)
    telemetry: dict[str, Any] | None = None
    total_ms: int | None = None
    total_steps: int | None = None
    error: dict[str, Any] | None = None
    phase: TurnPhase | None = None
    transitions: list[TransitionRecord] = Field(default_factory=list)


def _merge_custom_artifact(
    existing: CustomArtifactRecord | None,
    payload: CustomArtifactPayload,
) -> CustomArtifactRecord:
    """按 replace / merge / append 三种语义增量归约自定义交付物。"""
    incoming_data = dict(payload.data)
    if existing is None or payload.mode == "replace":
        return CustomArtifactRecord(
            artifact_id=payload.artifact_id,
            artifact_type=payload.artifact_type,
            title=payload.title or (existing.title if existing else ""),
            data=incoming_data,
            schema_version=payload.schema_version if payload.schema_version is not None else (
                existing.schema_version if existing else None
            ),
            metadata={**(existing.metadata if existing else {}), **payload.metadata},
        )

    next_data = dict(existing.data)
    if payload.mode == "merge":
        next_data.update(incoming_data)
    elif payload.mode == "append":
        old_items = next_data.get("items")
        new_items = incoming_data.get("items")
        if isinstance(old_items, list) and isinstance(new_items, list):
            next_data["items"] = [*old_items, *new_items]
        for k, v in incoming_data.items():
            if k == "items" and isinstance(old_items, list) and isinstance(new_items, list):
                continue
            if k in next_data and isinstance(next_data[k], str) and isinstance(v, str):
                next_data[k] = next_data[k] + v
            elif k in next_data and isinstance(next_data[k], list) and isinstance(v, list):
                next_data[k] = [*next_data[k], *v]
            else:
                next_data[k] = v

    return CustomArtifactRecord(
        artifact_id=payload.artifact_id,
        artifact_type=payload.artifact_type or existing.artifact_type,
        title=payload.title or existing.title,
        data=next_data,
        schema_version=payload.schema_version if payload.schema_version is not None else existing.schema_version,
        metadata={**existing.metadata, **payload.metadata},
    )


def _align_status_with_terminal_phase(
    phase: TurnPhase,
    current_status: TurnSnapshotStatus,
    finish_reason: str | None = None,
) -> TurnSnapshotStatus:
    """将快照 status 与既定终态 phase 严格对齐，避免出现 status='completed'/phase='failed' 分裂快照。"""
    if phase == "failed":
        return "error"
    if phase == "cancelled":
        return "cancelled"
    if phase == "parked_hitl":
        return "awaiting_hitl"
    if finish_reason == "refused" or current_status == "refused":
        return "refused"
    return "completed"


class TurnFrameAccumulator:
    """服务端 SSE v1 帧有状态归约器，与前端 `reduceTurnFrame` 对称产出 `TurnSnapshot`。

    参数说明：
    - `strict_transitions`: 为 `True` 时遇到非法阶段跃迁或不连续 `from_phase` 立即抛出
      `InvalidTransitionError`；为 `False`（默认）时静默忽略以保障宽松历史回放。

    `extra` 聚合策略：
    - 各事件负载通过 `extra="allow"` 保留未知扩展字段以便前向兼容传输，但 `TurnFrameAccumulator`
      默认不将事件顶层未知 `extra` 键合并进固定结构的 `TurnSnapshot`，防止污染持久化快照；
      业务侧如需提取扩展字段，请在消费 `SseEventFrame.payload.model_extra` 时自行处理。
    """

    def __init__(
        self,
        *,
        run_id: str = "",
        conversation_uid: str = "",
        mode: str = "default",
        enforce_monotonic_seq: bool = True,
        strict_transitions: bool = False,
    ) -> None:
        self._enforce_monotonic_seq = enforce_monotonic_seq
        self._strict_transitions = strict_transitions
        self._last_seq = 0
        self._frame_count = 0
        self._run_id = run_id
        self._conversation_uid = conversation_uid
        self._mode = mode
        self._status: TurnSnapshotStatus = "idle"
        self._finish_reason: str | None = None
        self._reason_detail: str | None = None
        self._thinking_chunks: list[str] = []
        self._thinking_elapsed_ms = 0
        self._content_chunks: list[str] = []
        self._clean_content: str | None = None
        self._steps: dict[str, SnapshotStepRecord] = {}
        self._step_order: list[str] = []
        self._charts: dict[str, dict[str, Any]] = {}
        self._custom_artifacts: dict[str, CustomArtifactRecord] = {}
        self._tables: dict[str, dict[str, Any]] = {}
        self._citations: list[dict[str, Any]] = []
        self._citation_keys: set[str] = set()
        self._evidence_meta: dict[str, Any] = {}
        self._context_compacted: dict[str, Any] | None = None
        self._pending_hitl: HitlRequestPayload | None = None
        self._tasks: dict[str, AsyncTaskRecord] = {}
        self._usage: dict[str, Any] = {}
        self._telemetry: dict[str, Any] | None = None
        self._total_ms: int | None = None
        self._total_steps: int | None = None
        self._error: dict[str, Any] | None = None
        self._phase: TurnPhase | None = None
        self._transitions: list[TransitionRecord] = []
        self._terminal_frame_seen: bool = False

    @property
    def last_seq(self) -> int:
        return self._last_seq

    @property
    def content_text(self) -> str:
        return "".join(self._content_chunks)

    @property
    def thinking_text(self) -> str:
        return "".join(self._thinking_chunks)

    def _ensure_step(self, step_id: str, **defaults: Any) -> SnapshotStepRecord:
        existing = self._steps.get(step_id)
        if existing is None:
            existing = SnapshotStepRecord(
                step_id=step_id,
                tool_name=str(defaults.get("tool_name") or step_id),
                title=str(defaults.get("title") or step_id),
                stage=defaults.get("stage"),
                step_index=defaults.get("step_index"),
                phase=defaults.get("phase"),
                category=defaults.get("category"),
                tool_call_id=defaults.get("tool_call_id"),
                parent_step_id=defaults.get("parent_step_id"),
                subagent_id=defaults.get("subagent_id"),
                subagent_title=defaults.get("subagent_title"),
                status=defaults.get("status", "running"),
                args_summary=defaults.get("args_summary"),
                hidden=bool(defaults.get("hidden", False)),
                is_meta=bool(defaults.get("is_meta", False)),
            )
            self._steps[step_id] = existing
            self._step_order.append(step_id)
        return existing

    def _finalize_running_steps(self, terminal_status: Literal["warn", "error"]) -> None:
        """终态兜底收敛所有残余 running 态主步骤与子代理步骤，与前端状态机保持严格对称。"""
        for step_id in self._step_order:
            step = self._steps[step_id]
            new_subs = []
            subs_changed = False
            for sub in step.subagent_steps:
                if sub.status == "running":
                    new_subs.append(sub.model_copy(update={"status": terminal_status, "ok": False}))
                    subs_changed = True
                else:
                    new_subs.append(sub)
            step_update: dict[str, Any] = {}
            if step.status == "running":
                step_update["status"] = terminal_status
                step_update["ok"] = False
            if subs_changed:
                step_update["subagent_steps"] = new_subs
            if step_update:
                self._steps[step_id] = step.model_copy(update=step_update)

    def apply(self, frame: SseEventFrame) -> None:
        """按严格单调 seq（可选关闭以适配未编序内部流）幂等消费一条强类型 SSE v1 事件帧。"""
        if self._enforce_monotonic_seq and frame.seq <= self._last_seq and self._last_seq > 0:
            return
        if frame.seq > self._last_seq:
            self._last_seq = frame.seq
        self._frame_count += 1
        p = frame.payload
        # 终态单调保护：一旦收到 done/error 终态帧，忽略除异步任务账本更新外的迟到帧，防止篡改终态快照与内容
        if self._terminal_frame_seen and not isinstance(
            p, (AsyncTaskCreatedPayload, AsyncTaskUpdatedPayload)
        ):
            return
        # 终态阶段单调保护：phase 已进入终态时，仅允许同终态 done/error 收敛与异步任务账本更新
        if self._phase in TERMINAL_TURN_PHASES and not isinstance(
            p, (DonePayload, ErrorPayload, AsyncTaskCreatedPayload, AsyncTaskUpdatedPayload)
        ):
            return
        if self._status == "idle" and not isinstance(p, (HitlRequestEventPayload, DonePayload, ErrorPayload)):
            self._status = "streaming"

        if isinstance(p, RunStartedPayload):
            self._run_id = p.run_id
            self._conversation_uid = p.conversation_uid
            self._mode = p.mode
            self._status = "streaming"
            self._error = None
            self._pending_hitl = None
            if self._phase is None:
                self._phase = "ingress"
                self._transitions = []
        elif isinstance(p, PhaseChangedPayload):
            if not p.is_subagent:
                # 终态单调保护：已进入终态时同时忽略阶段覆写与迟到跃迁追加，确保 transitions[-1] 与 phase 一致
                if self._phase in TERMINAL_TURN_PHASES:
                    return
                if not is_allowed_transition(p.from_phase, p.to_phase):
                    if self._strict_transitions:
                        raise InvalidTransitionError(p.from_phase, p.to_phase)
                    return
                if self._phase is not None and p.from_phase != self._phase:
                    if self._strict_transitions:
                        raise InvalidTransitionError(
                            self._phase,
                            p.to_phase,
                            f"当前阶段为 {self._phase!r}，收到不连续跃迁来源 {p.from_phase!r}",
                        )
                    return
                self._phase = p.to_phase
                self._transitions.append(
                    TransitionRecord(
                        from_phase=p.from_phase,
                        to_phase=p.to_phase,
                        step=p.step,
                        reason=p.reason,
                        timestamp_ms=p.timestamp_ms,
                        metadata=dict(p.metadata),
                    )
                )
        elif isinstance(p, ThinkingDeltaPayload):
            if self._status == "idle":
                self._status = "streaming"
            if p.delta:
                self._thinking_chunks.append(p.delta)
            if p.elapsed_ms is not None:
                self._thinking_elapsed_ms = p.elapsed_ms
        elif isinstance(p, ContentDeltaPayload):
            if self._status == "idle":
                self._status = "streaming"
            self._content_chunks.append(p.delta)
            self._clean_content = None
        elif isinstance(p, ContentResetPayload):
            self._content_chunks.clear()
            self._clean_content = ""
        elif isinstance(p, ContextCompactedPayload):
            self._context_compacted = {
                "beforeTokens": p.before_tokens,
                "afterTokens": p.after_tokens,
                "keptMessages": p.kept_messages,
            }
        elif isinstance(p, StepStartPayload):
            if p.step_id in self._steps:
                cur = self._steps[p.step_id]
                self._steps[p.step_id] = cur.model_copy(
                    update={
                        "tool_name": p.tool_name,
                        "title": p.title,
                        "stage": p.stage,
                        "step_index": p.step_index,
                        "phase": p.phase,
                        "category": p.category,
                        "tool_call_id": p.tool_call_id,
                        "parent_step_id": p.parent_step_id,
                        "subagent_id": p.subagent_id,
                        "subagent_title": p.subagent_title,
                        "args_summary": p.args_summary,
                        "hidden": bool(p.hidden),
                        "is_meta": bool(p.is_meta),
                        "status": "running",
                        "ok": None,
                        "latency_ms": 0,
                        "summary": None,
                        "error_code": None,
                        "result_summary": None,
                        "masked": False,
                        "retries": [],
                        "subagent_steps": [],
                    }
                )
            else:
                self._ensure_step(
                    p.step_id,
                    tool_name=p.tool_name,
                    title=p.title,
                    stage=p.stage,
                    step_index=p.step_index,
                    phase=p.phase,
                    category=p.category,
                    tool_call_id=p.tool_call_id,
                    parent_step_id=p.parent_step_id,
                    subagent_id=p.subagent_id,
                    subagent_title=p.subagent_title,
                    status="running",
                    args_summary=p.args_summary,
                    hidden=bool(p.hidden),
                    is_meta=bool(p.is_meta),
                )
        elif isinstance(p, StepRetryPayload):
            step = self._ensure_step(p.step_id, status="running")
            retries = list(step.retries)
            retries.append(
                SnapshotStepRetryRecord(
                    attempt=p.attempt,
                    max_attempts=p.max_attempts,
                    reason_code=p.reason_code,
                    reason_text=p.reason_text,
                    fix_hint=p.fix_hint,
                )
            )
            self._steps[p.step_id] = step.model_copy(update={"retries": retries})
        elif isinstance(p, StepEndPayload):
            step = self._ensure_step(p.step_id, status=p.status)
            self._steps[p.step_id] = step.model_copy(
                update={
                    "status": p.status,
                    "latency_ms": p.latency_ms,
                    "ok": p.ok if p.ok is not None else (p.status in {"ok", "cached"}),
                    "result_summary": p.result_summary if p.result_summary is not None else step.result_summary,
                    "masked": p.masked or step.masked,
                    "summary": p.summary if p.summary is not None else step.summary,
                    "error_code": p.error_code,
                    "tool_call_id": p.tool_call_id if p.tool_call_id is not None else step.tool_call_id,
                    "parent_step_id": p.parent_step_id if p.parent_step_id is not None else step.parent_step_id,
                    "subagent_id": p.subagent_id if p.subagent_id is not None else step.subagent_id,
                    "subagent_title": p.subagent_title if p.subagent_title is not None else step.subagent_title,
                }
            )
        elif isinstance(p, SubagentStepPayload):
            step = self._ensure_step(p.parent_step_id, tool_name="subagent", title=p.subagent_title, status="running")
            subs = list(step.subagent_steps)
            existing_idx: int | None = None
            for idx, cur_sub in enumerate(subs):
                if (cur_sub.subagent_id, cur_sub.step_id) == (p.subagent_id, p.step_id):
                    existing_idx = idx
                    break
            prev_sub = subs[existing_idx] if existing_idx is not None else None
            sub_item = SnapshotSubagentStepRecord(
                step_id=p.step_id,
                subagent_id=p.subagent_id,
                subagent_title=p.subagent_title,
                title=p.title,
                status=p.status,
                step_index=p.step_index if p.step_index is not None else (prev_sub.step_index if prev_sub else None),
                phase=p.phase if p.phase is not None else (prev_sub.phase if prev_sub else None),
                category=p.category if p.category is not None else (prev_sub.category if prev_sub else None),
                summary=p.summary if p.summary is not None else (prev_sub.summary if prev_sub else None),
                tool_name=p.tool_name if p.tool_name is not None else (prev_sub.tool_name if prev_sub else None),
                latency_ms=p.latency_ms if p.latency_ms is not None else (prev_sub.latency_ms if prev_sub else None),
                ok=p.ok if p.ok is not None else (prev_sub.ok if prev_sub else None),
                error_code=p.error_code if p.error_code is not None else (prev_sub.error_code if prev_sub else None),
                args_summary=(
                    p.args_summary if p.args_summary is not None else (prev_sub.args_summary if prev_sub else None)
                ),
                result_summary=(
                    p.result_summary
                    if p.result_summary is not None
                    else (prev_sub.result_summary if prev_sub else None)
                ),
            )
            if existing_idx is not None:
                subs[existing_idx] = sub_item
            else:
                subs.append(sub_item)
            self._steps[p.parent_step_id] = step.model_copy(update={"subagent_steps": subs})
        elif isinstance(p, ChartArtifactPayload):
            self._charts[p.chart_id] = p.model_dump(mode="python", by_alias=True, exclude_none=True, exclude={"seq"})
        elif isinstance(p, CustomArtifactPayload):
            prev_art = self._custom_artifacts.get(p.artifact_id)
            self._custom_artifacts[p.artifact_id] = _merge_custom_artifact(prev_art, p)
        elif isinstance(p, EvidenceTablePayload):
            self._tables[p.table_id] = p.model_dump(mode="python", by_alias=True, exclude_none=True, exclude={"seq"})
        elif isinstance(p, EvidenceMetaPayload):
            if p.citations:
                for citation in p.citations:
                    sig = json.dumps(
                        citation,
                        sort_keys=True,
                        ensure_ascii=False,
                        separators=(",", ":"),
                        allow_nan=False,
                        default=_json_default,
                    )
                    if sig not in self._citation_keys:
                        self._citation_keys.add(sig)
                        self._citations.append(dict(citation))
            if p.metadata:
                self._evidence_meta.update(p.metadata)
        elif isinstance(p, HitlRequestEventPayload):
            self._status = "awaiting_hitl"
            # 不在此抢跑改写 self._phase，交由 phase_changed(finalize -> parked_hitl) 或 done 统一驱动终态
            self._pending_hitl = HitlRequestPayload(
                request_id=p.request_id,
                kind=p.kind,
                prompt=p.prompt,
                entity_type=p.entity_type,
                options=list(p.options),
                multi_select=p.multi_select,
                fields=list(p.fields),
                initial_values=dict(p.initial_values),
                submit_label=p.submit_label,
                allow_custom_input=p.allow_custom_input,
                custom_input_label=p.custom_input_label,
                custom_input_placeholder=p.custom_input_placeholder,
                metadata=dict(p.metadata),
            )
        elif isinstance(p, AsyncTaskCreatedPayload):
            self._tasks[p.task_uid] = merge_task_record(
                self._tasks.get(p.task_uid),
                {
                    "taskUid": p.task_uid,
                    "taskType": p.task_type,
                    "title": p.title,
                    "status": p.status,
                    "conversationUid": self._conversation_uid or None,
                    "summaryPayload": dict(p.summary_payload),
                },
            )
        elif isinstance(p, AsyncTaskUpdatedPayload):
            patch: dict[str, Any] = {
                "taskUid": p.task_uid,
                "status": p.status,
                "stage": p.stage,
                "conversationUid": self._conversation_uid or None,
                "artifact": p.artifact,
                "errorMessage": p.error_message,
            }
            if p.progress_pct is not None:
                patch["progressPct"] = p.progress_pct
            self._tasks[p.task_uid] = merge_task_record(self._tasks.get(p.task_uid), patch)
        elif isinstance(p, DonePayload):
            self._finish_reason = p.finish_reason
            self._reason_detail = p.reason_detail
            self._usage = dict(p.usage) if isinstance(p.usage, Mapping) else {}
            self._telemetry = dict(p.telemetry) if isinstance(p.telemetry, Mapping) else self._telemetry
            self._total_ms = p.total_ms if p.total_ms is not None else self._total_ms
            self._total_steps = p.total_steps if p.total_steps is not None else self._total_steps
            if self._phase in TERMINAL_TURN_PHASES:
                self._status = _align_status_with_terminal_phase(self._phase, self._status, p.finish_reason)
            else:
                if p.finish_reason == "cancelled":
                    self._status = "cancelled"
                    self._phase = "cancelled"
                elif p.finish_reason in {"hitl_paused", "disambiguation_required"}:
                    self._status = "awaiting_hitl"
                    self._phase = "parked_hitl"
                elif p.finish_reason == "refused":
                    self._status = "refused"
                    self._phase = "done"
                else:
                    self._status = "completed"
                    self._phase = "done"
            self._finalize_running_steps("warn")
            self._clean_content = self._compute_clean_content()
            self._terminal_frame_seen = True
        elif isinstance(p, ErrorPayload):
            if self._phase in TERMINAL_TURN_PHASES:
                if self._phase == "failed":
                    self._status = "error"
                    self._error = {
                        "errorCode": p.error_code,
                        "message": p.message,
                        "retryable": p.retryable,
                    }
                else:
                    # 非 failed 终态下收到 error 帧：对齐既定终态且不覆写 _status / _error
                    self._status = _align_status_with_terminal_phase(self._phase, self._status)
            else:
                self._status = "error"
                self._phase = "failed"
                self._error = {
                    "errorCode": p.error_code,
                    "message": p.message,
                    "retryable": p.retryable,
                }
            self._finalize_running_steps("error")
            self._terminal_frame_seen = True

    def _compute_clean_content(self) -> str:
        raw = self.content_text
        cleaned = strip_dangling_chart_placeholders(raw, self._charts.keys())
        valid_art_keys: set[str] = set()
        for aid, rec in self._custom_artifacts.items():
            valid_art_keys.add(aid)
            valid_art_keys.add(f"{rec.artifact_type}:{aid}")
        return strip_dangling_artifact_placeholders(cleaned, valid_art_keys)

    def to_snapshot(self) -> TurnSnapshot:
        """导出与前端 TurnViewState 同构的持久化快照对象。"""
        raw_content = self.content_text
        clean = self._clean_content if self._clean_content is not None else self._compute_clean_content()
        return TurnSnapshot(
            run_id=self._run_id,
            conversation_uid=self._conversation_uid,
            mode=self._mode,
            status=self._status,
            finish_reason=self._finish_reason,
            reason_detail=self._reason_detail,
            thinking_text=self.thinking_text,
            thinking_elapsed_ms=self._thinking_elapsed_ms,
            content=raw_content,
            clean_content=clean,
            steps=[self._steps[sid] for sid in self._step_order],
            charts=list(self._charts.values()),
            custom_artifacts=list(self._custom_artifacts.values()),
            evidence_tables=list(self._tables.values()),
            citations=list(self._citations),
            evidence_meta=dict(self._evidence_meta),
            context_compacted=dict(self._context_compacted) if self._context_compacted is not None else None,
            pending_hitl=self._pending_hitl,
            tasks=list(self._tasks.values()),
            usage=dict(self._usage),
            telemetry=dict(self._telemetry) if self._telemetry is not None else None,
            total_ms=self._total_ms,
            total_steps=self._total_steps,
            error=dict(self._error) if self._error is not None else None,
            phase=self._phase,
            transitions=list(self._transitions),
        )
