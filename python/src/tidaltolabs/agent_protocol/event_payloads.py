"""SSE v1 全部 19 类事件负载 Pydantic 模型与注册映射。"""

from __future__ import annotations

from typing import Any, Literal, cast

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator
from pydantic.alias_generators import to_camel

from tidaltolabs.agent_protocol._schema import load_protocol_schema
from tidaltolabs.agent_protocol._wire import _validate_done_usage_wire
from tidaltolabs.agent_protocol.phases import TurnPhase
from tidaltolabs.agent_protocol.tasks import ArtifactRef, HitlFormField, HitlKind, HitlOption, TaskStatus

SseEventType = Literal[
    "run_started",
    "thinking_delta",
    "content_delta",
    "content_reset",
    "context_compacted",
    "step_start",
    "step_retry",
    "step_end",
    "subagent_step",
    "chart",
    "custom_artifact",
    "evidence_table",
    "evidence_meta",
    "hitl_request",
    "async_task_created",
    "async_task_updated",
    "phase_changed",
    "done",
    "error",
]

FinishReason = Literal[
    "stop",
    "max_steps",
    "cancelled",
    "hitl_paused",
    "refused",
    "disambiguation_required",
    "circuit_breaker",
]

_DEFS: dict[str, Any] = load_protocol_schema()["$defs"]

ALLOWED_EVENTS: frozenset[str] = frozenset(cast(list[str], _DEFS["SseEventType"]["enum"]))
FINISH_REASONS: tuple[FinishReason, ...] = tuple(cast(list[FinishReason], _DEFS["FinishReason"]["enum"]))


class SsePayloadBase(BaseModel):
    """SSE 事件负载基类，强制包含单调正整数 seq，并允许向后兼容扩展字段。"""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="allow",
    )

    seq: StrictInt = Field(ge=1)


class RunStartedPayload(SsePayloadBase):
    """运行开始事件负载。"""

    run_id: str = Field(min_length=1)
    conversation_uid: str = Field(min_length=1)
    mode: str = Field(min_length=1)
    resumed_from_seq: StrictInt | None = Field(default=None, ge=0)
    # v1.3 可选 Checkpoint 溯源字段（缺省 None 时 exclude_none=True 零 diff）
    runtime_key: str | None = None
    checkpoint_id: str | None = None
    checkpoint_sha: str | None = None


class ThinkingDeltaPayload(SsePayloadBase):
    """深度思考增量流负载（可选透传 thinking 签名以支持跨轮无损回放）。"""

    delta: str
    # 事件级透传元信息，TurnSnapshot 不单独按步骤持久化
    step_id: str | None = None
    elapsed_ms: StrictInt | None = Field(default=None, ge=0)
    done: StrictBool = False
    signature: str | None = None


class ContentDeltaPayload(SsePayloadBase):
    """回答正文增量流负载。"""

    delta: str


class ContentResetPayload(SsePayloadBase):
    """正文流式缓冲重置负载（用于出口改写或独白回滚时清空前端已累积增量）。"""

    reason: str | None = None


class ContextCompactedPayload(SsePayloadBase):
    """长对话上下文微压缩结果通知负载。"""

    before_tokens: StrictInt = Field(ge=0)
    after_tokens: StrictInt = Field(ge=0)
    kept_messages: StrictInt = Field(default=0, ge=0)


class StepStartPayload(SsePayloadBase):
    """工具调用或前置阶段开始负载。"""

    step_id: str = Field(min_length=1)
    tool_name: str = Field(min_length=1)
    title: str = Field(min_length=1)
    stage: str | None = None
    step_index: StrictInt | None = Field(default=None, ge=0)
    phase: str | None = None
    category: str | None = None
    tool_call_id: str | None = None
    args_summary: dict[str, Any] | None = None
    parent_step_id: str | None = None
    subagent_id: str | None = None
    subagent_title: str | None = None
    hidden: StrictBool = False
    is_meta: StrictBool = False


class StepRetryPayload(SsePayloadBase):
    """步骤或规则护栏自愈重试通知负载。"""

    step_id: str = Field(min_length=1)
    attempt: StrictInt = Field(ge=1)
    max_attempts: StrictInt = Field(ge=1)
    reason_code: str = Field(min_length=1)
    reason_text: str = ""
    fix_hint: str = ""


class StepEndPayload(SsePayloadBase):
    """工具调用或前置阶段结束负载。"""

    step_id: str = Field(min_length=1)
    status: Literal["ok", "error", "cached", "blocked", "warn"]
    latency_ms: StrictInt = Field(ge=0)
    summary: str | None = None
    error_code: str | None = None
    ok: StrictBool | None = None
    tool_call_id: str | None = None
    result_summary: dict[str, Any] | None = None
    masked: StrictBool = False
    parent_step_id: str | None = None
    subagent_id: str | None = None
    subagent_title: str | None = None


class SubagentStepPayload(SsePayloadBase):
    """深度=1 子代理嵌套步骤透传负载（与主循环步骤同构支持 stepIndex/phase/category/resultSummary）。"""

    parent_step_id: str = Field(min_length=1)
    subagent_id: str = Field(min_length=1)
    subagent_title: str = Field(min_length=1)
    step_id: str = Field(min_length=1)
    status: Literal["running", "ok", "error", "cached", "blocked", "warn"]
    title: str = Field(min_length=1)
    step_index: StrictInt | None = Field(default=None, ge=0)
    phase: str | None = None
    category: str | None = None
    summary: str | None = None
    tool_name: str | None = Field(default=None, min_length=1)
    latency_ms: StrictInt | None = Field(default=None, ge=0)
    ok: StrictBool | None = None
    error_code: str | None = None
    args_summary: dict[str, Any] | None = None
    result_summary: dict[str, Any] | None = None


class ChartArtifactPayload(SsePayloadBase):
    """可视化图表或结构图证据负载。"""

    chart_id: str = Field(min_length=1)
    chart_type: str = Field(min_length=1)
    title: str
    option: dict[str, Any] = Field(default_factory=dict)
    diagram_code: str | None = None


class CustomArtifactPayload(SsePayloadBase):
    """开放自定义交付物负载（Canvas、Code Diff、导图或结构化表单预览，支持 replace/merge/append）。"""

    artifact_id: str = Field(min_length=1)
    artifact_type: str = Field(min_length=1)
    title: str = ""
    mode: Literal["replace", "merge", "append"] = "replace"
    data: dict[str, Any] = Field(default_factory=dict)
    schema_version: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class EvidenceTablePayload(SsePayloadBase):
    """结构化明细表格证据负载（单帧单表，业务域标识统一放入 metadata）。"""

    table_id: str = Field(min_length=1)
    title: str
    columns: list[str]
    rows: list[dict[str, Any] | list[Any]]
    total_rows: StrictInt = Field(ge=0)
    truncated: StrictBool = False
    masked_columns: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class EvidenceMetaPayload(SsePayloadBase):
    """通用引用来源与结构化元数据证据负载（数据源审计信息统一放入 metadata）。"""

    citations: list[dict[str, Any]] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class HitlRequestEventPayload(SsePayloadBase):
    """人机协同暂停卡事件负载（支持单选消歧、多选、结构化动态表单与自定义输入出口）。"""

    request_id: str = Field(min_length=1)
    kind: HitlKind
    prompt: str
    entity_type: str | None = None
    options: list[HitlOption] = Field(default_factory=list)
    multi_select: StrictBool = False
    fields: list[HitlFormField] = Field(default_factory=list)
    initial_values: dict[str, Any] = Field(default_factory=dict)
    submit_label: str | None = None
    allow_custom_input: StrictBool = True
    custom_input_label: str | None = None
    custom_input_placeholder: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class AsyncTaskCreatedPayload(SsePayloadBase):
    """异步后台任务创建事件负载。"""

    task_uid: str = Field(min_length=1)
    task_type: str = Field(min_length=1)
    title: str
    status: TaskStatus
    summary_payload: dict[str, Any] = Field(default_factory=dict)


class AsyncTaskUpdatedPayload(SsePayloadBase):
    """异步后台任务进度或终态更新负载。"""

    task_uid: str = Field(min_length=1)
    status: TaskStatus
    stage: str | None = None
    progress_pct: StrictInt | None = Field(default=None, ge=0, le=100)
    artifact: ArtifactRef | None = None
    error_message: str | None = None


class PhaseChangedPayload(SsePayloadBase):
    """第 19 类事件：水平触发状态机实时阶段跃迁事件负载。"""

    from_phase: TurnPhase
    to_phase: TurnPhase
    step: StrictInt = Field(default=0, ge=0)
    reason: str = ""
    is_subagent: StrictBool = False
    subagent_id: str | None = None
    timestamp_ms: StrictInt | None = Field(default=None, ge=0)
    metadata: dict[str, Any] = Field(default_factory=dict)


class DonePayload(SsePayloadBase):
    """回合结束终态负载。"""

    finish_reason: FinishReason
    reason_detail: str | None = None
    usage: dict[str, Any] = Field(default_factory=dict)
    telemetry: dict[str, Any] | None = None
    total_ms: StrictInt | None = Field(default=None, ge=0)
    total_steps: StrictInt | None = Field(default=None, ge=0)
    # 事件级透传审计主键元信息，TurnSnapshot 不单独持久化
    audit_id: StrictInt | None = Field(default=None, ge=0)
    # v1.3 可选 Checkpoint 溯源字段（缺省 None 时 exclude_none=True 零 diff）
    runtime_key: str | None = None
    checkpoint_id: str | None = None
    checkpoint_sha: str | None = None

    @field_validator("usage", mode="before")
    @classmethod
    def _validate_usage_fields(cls, value: Any) -> dict[str, Any]:
        """校验 `usage` 中已知 camelCase 统计字段（含 `reasoningTokens`）的类型与非负约束。"""
        return _validate_done_usage_wire(value)


class ErrorPayload(SsePayloadBase):
    """回合异常终态负载。"""

    error_code: str = Field(min_length=1)
    message: str
    retryable: StrictBool = False


SseEventPayload = (
    RunStartedPayload
    | ThinkingDeltaPayload
    | ContentDeltaPayload
    | ContentResetPayload
    | ContextCompactedPayload
    | StepStartPayload
    | StepRetryPayload
    | StepEndPayload
    | SubagentStepPayload
    | ChartArtifactPayload
    | CustomArtifactPayload
    | EvidenceTablePayload
    | EvidenceMetaPayload
    | HitlRequestEventPayload
    | AsyncTaskCreatedPayload
    | AsyncTaskUpdatedPayload
    | PhaseChangedPayload
    | DonePayload
    | ErrorPayload
)

_PAYLOAD_MODELS: dict[str, type[SsePayloadBase]] = {
    "run_started": RunStartedPayload,
    "thinking_delta": ThinkingDeltaPayload,
    "content_delta": ContentDeltaPayload,
    "content_reset": ContentResetPayload,
    "context_compacted": ContextCompactedPayload,
    "step_start": StepStartPayload,
    "step_retry": StepRetryPayload,
    "step_end": StepEndPayload,
    "subagent_step": SubagentStepPayload,
    "chart": ChartArtifactPayload,
    "custom_artifact": CustomArtifactPayload,
    "evidence_table": EvidenceTablePayload,
    "evidence_meta": EvidenceMetaPayload,
    "hitl_request": HitlRequestEventPayload,
    "async_task_created": AsyncTaskCreatedPayload,
    "async_task_updated": AsyncTaskUpdatedPayload,
    "phase_changed": PhaseChangedPayload,
    "done": DonePayload,
    "error": ErrorPayload,
}
