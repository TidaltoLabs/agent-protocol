# tidaltolabs-agent-protocol

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

`TidaltoLabs/agent-kit` 的 Python 端同源通信契约包（PEP 420 原生命名空间包 `tidaltolabs.agent_protocol`），基于 Pydantic v2 提供 CamelCase/SnakeCase 自动映射、18 类 SSE v1 事件帧构建/校验、`TurnSnapshot`/`TurnFrameAccumulator` 状态机快照、双审计记录及内联占位符处理。

## 安装

当前稳定线为 `0.5.1`，`v1.0.0-beta.1` 水平触发同构版已作为 PEP 440 预发布版（`1.0.0b1`）上线 PyPI：

```bash
# 安装 v1.0.0-beta.1 预发布版（推荐联调使用）
pip install "tidaltolabs-agent-protocol==1.0.0b1"
# 或开启预发布解析
pip install --pre tidaltolabs-agent-protocol

# uv 项目中添加预发布依赖
uv add --prerelease=allow "tidaltolabs-agent-protocol>=1.0.0b1"
```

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
    cleaned = strip_dangling_artifact_placeholders(cleaned, valid_refs={("report", "r1")})
    print(frame.event, frame.seq, cleaned)

# 3. 零二次 JSON 编码直接构建帧并累计为同构 TurnSnapshot
acc = TurnFrameAccumulator(run_id="run_1", conversation_uid="conv_1", mode="assistant")
acc.feed(build_sse_frame("content_delta", seq=1, delta="核心结论已生成。"))
acc.feed(
    build_sse_frame(
        "done",
        seq=2,
        finishReason="stop",
        telemetry={"phase": "done", "transitions": []},
    )
)
snap = acc.build_snapshot()
print(snap.status, snap.phase)

# 4. 构造统一 Canonical 消息
msg = CanonicalMessage(role="assistant", blocks=[TextBlock(text="核心结论已生成。")])
print(msg.model_dump_json(by_alias=True))
```

## 核心导出概览

- **SSE v1 帧**：`ALLOWED_EVENTS`（18 类）、`SseEventFrame`、`build_sse_frame`、`format_sse_frame`、`parse_sse_frame`、`ProtocolValidationError`
- **状态机与快照**：`TurnPhase`（11 态）、`TransitionRecord`、`TurnSnapshot`、`TurnFrameAccumulator`、`SnapshotStepRecord`、`CustomArtifactRecord`
- **消息与审计**：`CanonicalMessage`（6 类 `ContentBlock`）、`TurnAuditRecord`、`ToolAuditRecord`、`TurnUsage`
- **任务与占位符**：`AsyncTaskRecord`、`merge_task_record`、`normalize_task_status`、`ArtifactPlaceholder`、`extract_chart_placeholders`、`extract_artifact_placeholders`

## 本地验证

```bash
uv run --extra dev ruff check .
uv run --extra dev mypy src tests
uv run --extra dev pytest --cov=tidaltolabs.agent_protocol --cov-fail-under=85 -q
```

## 开源协议

[Apache-2.0](LICENSE)