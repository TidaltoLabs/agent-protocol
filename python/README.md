# tidaltolabs-agent-protocol

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](../LICENSE)

`TidaltoLabs/agent-kit` 的 Python 端同源通信契约包（PEP 420 原生命名空间包 `tidaltolabs.agent_protocol`，严禁在 `src/tidaltolabs/` 下放置 `__init__.py`），基于 Pydantic v2 提供 CamelCase/SnakeCase 双向别名映射、19 类 SSE v1 事件帧构建/校验、12 态强约束状态机、`TurnSnapshot`/`TurnFrameAccumulator` 归约器、审计记录与内联占位符处理。

## 安装

当前总仓统一预发布基准为 **`1.0.0b8`**（对应总仓 tag `v1.0.0-beta.8`）：

```bash
# uv（推荐）
uv add --prerelease=allow "tidaltolabs-agent-protocol==1.0.0b8"

# pip
pip install "tidaltolabs-agent-protocol==1.0.0b8"
```

运行时依赖：`pydantic>=2.7`。要求 Python `>=3.11`。

## 快速上手

```python
from tidaltolabs.agent_protocol import (
    CanonicalMessage,
    ContentDeltaPayload,
    TextBlock,
    TurnFrameAccumulator,
    build_sse_frame,
    format_sse_frame,
    parse_sse_frame,
    strip_dangling_artifact_placeholders,
    strip_dangling_chart_placeholders,
    validate_transition,
)

# 1. 构造并格式化标准 SSE v1 事件帧（自动输出 id 与 camelCase JSON）
raw = format_sse_frame(
    "content_delta",
    {
        "seq": 1,
        "delta": "分析完成，见图表：[[chart:rev_q4]] [[artifact:report:r1]]\n[[chart:missing]]",
    },
)

# 2. 解析并通过 isinstance 收窄联合负载（兼容 mypy --strict）
frame = parse_sse_frame(raw)
if isinstance(frame.payload, ContentDeltaPayload):
    cleaned = strip_dangling_chart_placeholders(frame.payload.delta, valid_chart_ids={"rev_q4"})
    cleaned = strip_dangling_artifact_placeholders(cleaned, valid_artifacts={"report:r1"})
    print(frame.event, frame.seq, cleaned)

# 3. 零二次 JSON 编码直接构建帧并累计为同构 TurnSnapshot
acc = TurnFrameAccumulator(run_id="run_1", conversation_uid="conv_1", mode="assistant")
acc.apply(build_sse_frame(1, "run_started", {"runId": "run_1", "conversationUid": "conv_1", "mode": "assistant"}))
acc.apply(build_sse_frame(2, "phase_changed", {"fromPhase": "ingress", "toPhase": "route", "step": 0}))
acc.apply(build_sse_frame(3, "content_delta", {"delta": "核心结论已生成。"}))
acc.apply(build_sse_frame(4, "done", {"finishReason": "stop", "usage": {"totalTokens": 128}}))
snap = acc.to_snapshot()
print(snap.status, snap.phase, snap.content)

# 4. 校验状态机跃迁与构造统一 Canonical 消息
validate_transition("ingress", "route")
msg = CanonicalMessage(role="assistant", blocks=[TextBlock(text="核心结论已生成。")])
print(msg.model_dump_json(by_alias=True))
```

## 核心导出概览（82 个公共符号）

- **状态机与跃迁**：`TURN_PHASES`（12 态）、`TERMINAL_TURN_PHASES`（4 终态）、`ALLOWED_TRANSITIONS`、`TurnPhase`、`is_turn_phase`、`is_allowed_transition`、`validate_transition`、`InvalidTransitionError`、`TransitionRecord`
- **SSE v1 帧**：`ALLOWED_EVENTS`（19 类）、`SseEventType`、`SseEventPayload`、`SseEventFrame`、`build_sse_frame`、`parse_sse_frame`、`format_sse_frame`、`ProtocolErrorCode`、`ProtocolValidationError` 及全部 19 个 `*Payload` 模型
- **回合快照**：`TurnSnapshotStatus`、`TurnSnapshot`、`SnapshotStepRecord`、`SnapshotStepRetryRecord`、`SnapshotSubagentStepRecord`、`CustomArtifactRecord`、`TurnFrameAccumulator`
- **消息模型**：`ProtocolModel`、`PersistedProtocolModel`、`MessageRole`、`ContentBlock`（`TextBlock` / `ThinkingBlock` / `ToolCallBlock` / `ToolResultBlock` / `ImageBlock` / `ArtifactRefBlock`）、`CanonicalMessage`
- **任务、HITL 与审计**：`TaskStatus`、`ArtifactRef`、`AsyncTaskRecord`、`merge_task_record`、`normalize_task_status`、`HitlKind`、`HitlAction`、`HitlFieldType`、`HitlOption`、`HitlFormField`、`HitlRequestPayload`、`HitlResolution`、`GuardSource`、`normalize_guard_source`、`DecisionTelemetry`、`TurnUsage`、`TurnAuditStatus`、`ToolAuditStatus`、`TurnAuditRecord`、`ToolAuditRecord`
- **占位符**：`ArtifactPlaceholder`、`extract_chart_placeholders`、`strip_dangling_chart_placeholders`、`extract_artifact_placeholders`、`strip_dangling_artifact_placeholders`

完整字段定义、默认值与校验规则请参阅：
- [使用指南](../docs/guide.md)
- [完整 API 参考](../docs/api-reference.md)
- [跨仓对接契约](../docs/integration.md)

## 本地验证

```bash
uv run --extra dev ruff check .
uv run --extra dev mypy src tests
uv run --extra dev pytest --cov=tidaltolabs.agent_protocol --cov-fail-under=85 -q
```

## 开源协议

[Apache-2.0](../LICENSE)
