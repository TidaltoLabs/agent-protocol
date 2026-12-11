# TidaltoLabs Agent Protocol (`agent-protocol`)

跨语言同源的 Agent 通信与运行时数据契约仓库，同时维护 Python（`tidaltolabs-agent-protocol`）与 TypeScript（`@tidaltolabs/agent-protocol`）双端强类型模型及跨语言黄金夹具，是 `TidaltoLabs/agent-kit` 生态的 L0 协议基座。

## 双包清单

| 包名 | 运行时 | 目录 | 用途 |
| --- | --- | --- | --- |
| `tidaltolabs-agent-protocol` | Python `>=3.10` (Pydantic v2) | `python/` | 后端 SSE v1 事件序列化/校验、Canonical 消息块、任务与 HITL/遥测模型 |
| `@tidaltolabs/agent-protocol` | TypeScript / Node `>=22` | `ts/` | 前端零依赖 SSE v1 事件解析、占位符工具与同源类型声明 |

## 协议核心规范

### 1. SSE v1 18 类流式事件帧（全部强制携带正整数 `seq`）

| 事件名 | 关键负载字段 | 触发时机与语义 |
| --- | --- | --- |
| `run_started` | `runId`, `conversationUid`, `mode`, `resumedFromSeq?` | 回合启动与断线重连首帧 |
| `thinking_delta` | `delta`, `stepId?`, `elapsedMs?`, `done?` | 模型深度思考过程增量流 |
| `content_delta` | `delta` | 最终面向用户的 Markdown 正文增量 |
| `content_reset` | `reason?` | 独白回滚或出口改写时重置流式正文缓冲 |
| `context_compacted` | `beforeTokens`, `afterTokens`, `keptMessages?` | 长对话上下文微压缩结果通知 |
| `step_start` | `stepId`, `toolName`, `title`, `stage?`, `stepIndex?`, `phase?`, `category?`, `argsSummary?` | 工具调用或前置阶段开始 |
| `step_retry` | `stepId`, `attempt`, `maxAttempts`, `reasonCode`, `reasonText?`, `fixHint?` | 工具/SQL 护栏自愈重试通知 |
| `step_end` | `stepId`, `status` (`ok`/`error`/`cached`/`blocked`/`warn`), `latencyMs`, `summary?`, `errorCode?`, `masked?` | 工具执行结束或缓存短路/策略拦截收口 |
| `subagent_step` | `parentStepId`, `subagentId`, `subagentTitle`, `stepId`, `status`, `title`, `summary?` | 深度=1 子代理嵌套步骤实时透传 |
| `chart` | `chartId`, `chartType`, `title`, `option`, `diagramCode?` | 内联 ECharts/结构图证据产物 |
| `custom_artifact` | `artifactId`, `artifactType`, `title`, `mode`, `data`, `schemaVersion?` | 开放自定义交付物事件（`replace`/`merge`/`append` 实时更新画布/组件） |
| `evidence_table` | `tableId`, `title`, `columns`, `rows`, `totalRows`, `scopeCode?`, `scopeName?`, `truncated?`, `exportTicket?` | 结构化明细表格证据 |
| `evidence_meta` | `citations`, `sqlTrace?`, `metadata?` | 引用来源与 SQL 溯源元数据 |
| `hitl_request` | `requestId`, `kind` (`clarification`/`disambiguation`/`approval`/`form`), `prompt`, `entityType?`, `options`, `fields?`, `multiSelect?` | 人工澄清、实体消歧、高风险审批、多选或结构化动态表单暂停卡 |
| `async_task_created` | `taskUid`, `taskType`, `title`, `status`, `summaryPayload?` | 异步后台长任务创建事件（兼容 `pending -> queued`） |
| `async_task_updated` | `taskUid`, `status`, `stage?`, `progressPct?`, `artifact?`, `errorMessage?` | 异步任务阶段推进及产物交付终态 |
| `done` | `finishReason` (`stop`/`max_steps`/`cancelled`/`hitl_paused`/`refused`/`disambiguation_required`/`circuit_breaker`), `reasonDetail?`, `usage`, `telemetry?` | 回合正常/暂停/熔断/中止终态帧 |
| `error` | `errorCode`, `message`, `retryable` | 回合异常终态帧 |

### 2. Canonical 6 类消息块
`CanonicalMessage` 统一承载 `text`、`thinking`、`tool_call`、`tool_result`、`image`、`artifact_ref`，支撑 OpenAI / Anthropic / Gemini 跨供应商无损上下文切换及异步交付卡片持久化。

### 3. 图表内联占位符契约
正文中使用 `[[chart:<chartId>]]` 引用由 `chart` 事件推送的图表；回合收口时通过 `strip_dangling_chart_placeholders` / `stripDanglingChartPlaceholders` 自动剔除未推送有效产物的悬空占位符。

## 本地验证

```bash
# Python 端
cd python
uv run --extra dev ruff check .
uv run --extra dev mypy src tests
uv run --extra dev pytest --cov=tidaltolabs.agent_protocol --cov-fail-under=85 -q

# TypeScript 端
cd ../ts
pnpm install --frozen-lockfile
pnpm run verify
```

## 开源协议

[Apache-2.0](LICENSE)
