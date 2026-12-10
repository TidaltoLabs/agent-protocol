# TidaltoLabs Agent Protocol (`agent-protocol`)

跨语言同源的 Agent 通信与运行时数据契约仓库，同时提供 Python（`tidaltolabs-agent-protocol`）与 TypeScript（`@tidaltolabs/agent-protocol`）实现。

## 包含内容

- **Canonical 消息模型**：`TextBlock` / `ThinkingBlock` / `ToolCallBlock` / `ToolResultBlock` / `ImageBlock` / `ArtifactRefBlock` 与 `CanonicalMessage`，支撑跨供应商无损上下文切换。
- **SSE v1 事件帧规范**：13 种标准流式事件（`run_started`、`thinking_delta`、`content_delta`、`step_start`、`step_end`、`subagent_step`、`chart`、`evidence_table`、`hitl_request`、`async_task_created`、`async_task_updated`、`done`、`error`）及 `parse_sse_frame` / `parseSseFrame` 严格校验。
- **通用任务与遥测模型**：`TurnUsage`、`ArtifactRef`、`AsyncTaskRecord`、`HitlRequestPayload`、`DecisionTelemetry` 与 `[[chart:id]]` 占位符工具。

## 本地验证

```bash
# Python 端
cd python
uv run --extra dev ruff check .
uv run --extra dev mypy src tests
uv run --extra dev pytest --cov -q

# TypeScript 端
cd ../ts
pnpm install
pnpm run verify
```
