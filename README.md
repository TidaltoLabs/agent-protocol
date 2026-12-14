# TidaltoLabs Agent Protocol (`agent-protocol`)

跨语言同源的 Agent 通信与运行时数据契约仓库，同时维护 Python（`tidaltolabs-agent-protocol`）与 TypeScript（`@tidaltolabs/agent-protocol`）双端强类型模型及跨语言黄金夹具，是 `TidaltoLabs/agent-kit` 生态的 L0 协议基座。

## 双包清单与版本频道

| 包名 | 运行时 | 当前预发布版 | 稳定频道 (`latest`) | 目录 | 用途 |
| --- | --- | --- | --- | --- | --- |
| `tidaltolabs-agent-protocol` | Python `>=3.10` (Pydantic v2) | `1.0.0b6`（PEP 440） | `0.5.1` | `python/` | 后端 SSE v1 帧构建/校验、Canonical 消息、状态机快照、双审计与任务模型 |
| `@tidaltolabs/agent-protocol` | TypeScript / Node `>=22` | `1.0.0-beta.6`（`beta` tag） | `0.5.1` | `ts/` | 前端零依赖 SSE v1 帧解析/序列化、占位符工具与同源类型声明 |

> 安装 `v1.0.0-beta.6` 预发布版本时，Python 端需使用 `--pre` 或显式 `==1.0.0b6` / `>=1.0.0b6`，Node 端需显式指定 `@beta` 或 `@1.0.0-beta.6`。

## 协议核心规范

### 1. SSE v1 19 类流式事件帧（全部强制携带正整数 `seq`）

| 事件名 | 关键负载字段 | 触发时机与语义 |
| --- | --- | --- |
| `run_started` | `runId`, `conversationUid`, `mode`, `resumedFromSeq?` | 回合启动与断线重连首帧 |
| `thinking_delta` | `delta`, `stepId?`, `elapsedMs?`, `done?` | 模型深度思考过程增量流 |
| `content_delta` | `delta` | 最终面向用户的 Markdown 正文增量 |
| `content_reset` | `reason?` | 独白回滚或出口改写时重置流式正文缓冲 |
| `context_compacted` | `beforeTokens`, `afterTokens`, `keptMessages?` | 长对话上下文微压缩结果通知 |
| `step_start` | `stepId`, `toolName`, `title`, `stage?`, `stepIndex?`, `phase?`, `category?`, `toolCallId?`, `argsSummary?`, `parentStepId?`, `subagentId?`, `subagentTitle?`, `hidden?`, `isMeta?` | 工具调用或前置阶段开始（`hidden`/`isMeta` 供 UI 折叠内部探测步） |
| `step_retry` | `stepId`, `attempt`, `maxAttempts`, `reasonCode`, `reasonText?`, `fixHint?` | 工具/SQL 护栏自愈重试通知 |
| `step_end` | `stepId`, `status` (`ok`/`error`/`cached`/`blocked`/`warn`), `latencyMs`, `summary?`, `errorCode?`, `ok?`, `toolCallId?`, `resultSummary?`, `masked?`, `parentStepId?`, `subagentId?`, `subagentTitle?` | 工具执行结束或缓存短路/策略拦截收口 |
| `subagent_step` | `parentStepId`, `subagentId`, `subagentTitle`, `stepId`, `status`, `title`, `summary?`, `toolName?`, `latencyMs?`, `ok?`, `errorCode?`, `argsSummary?` | 同构子代理嵌套步骤实时投影 |
| `chart` | `chartId`, `chartType`, `title`, `option`, `diagramCode?` | 内联 ECharts/结构图证据产物 |
| `custom_artifact` | `artifactId`, `artifactType`, `title`, `mode` (`replace`/`merge`/`append`), `data`, `schemaVersion?`, `metadata?` | 开放自定义交付物事件 |
| `evidence_table` | `tableId`, `title`, `columns`, `rows`, `totalRows`, `scopeCode?`, `scopeName?`, `truncated?`, `exportTicket?`, `maskedColumns?` | 结构化明细表格证据（统一标准 `scopeCode`/`scopeName`） |
| `evidence_meta` | `citations`, `sqlTrace?`, `metadata?` | 引用来源与 SQL 溯源元数据 |
| `hitl_request` | `requestId`, `kind` (`clarification`/`disambiguation`/`approval`/`form`), `prompt`, `entityType?`, `options`, `fields?`, `initialValues?`, `submitLabel?`, `multiSelect?`, `allowCustomInput?` | 人工澄清、实体消歧、高风险审批、多选或结构化动态表单暂停卡 |
| `async_task_created` | `taskUid`, `taskType`, `title`, `status`, `summaryPayload?` | 异步后台长任务创建事件 |
| `async_task_updated` | `taskUid`, `status`, `stage?`, `progressPct?`, `artifact?`, `errorMessage?` | 异步任务阶段推进及产物交付终态 |
| `phase_changed` | `fromPhase`, `toPhase`, `step?`, `reason?`, `isSubagent?`, `subagentId?`, `timestampMs?`, `metadata?` | 第 19 类事件：12 态水平触发状态机实时阶段跃迁事件 |
| `done` | `finishReason` (`stop`/`max_steps`/`cancelled`/`hitl_paused`/`refused`/`disambiguation_required`/`circuit_breaker`), `reasonDetail?`, `usage`, `telemetry?`, `totalMs?`, `totalSteps?`, `auditId?` | 回合正常/暂停/熔断/中止终态帧 |
| `error` | `errorCode`, `message`, `retryable` | 回合异常终态帧 |

### 2. 水平触发状态机契约（`TurnPhase` / `TransitionRecord` / `TurnSnapshot`）
- **`TurnPhase`（12 态）**：`"ingress"` | `"route"` | `"reconcile"` | `"call_llm"` | `"act_tools"` | `"exit_gate"` | `"synthesis"` | `"parked_hitl"` | `"finalize"` | `"done"` | `"failed"` | `"cancelled"`。
- **`TransitionRecord`**：记录状态跃迁轨迹（`fromPhase`, `toPhase`, `step`, `reason`, `timestampMs?`, `metadata`）。
- **`TurnSnapshot` & `TurnFrameAccumulator`**：Python 端可通过 `TurnFrameAccumulator` 将单轮 SSE 流式事件无损聚合为与历史持久化同构的 `TurnSnapshot`（包含 `phase`、`transitions`、`steps`、`charts`、`evidenceTables`、`customArtifacts` 等），前端 `@tidaltolabs/agent-state` 可对流式帧与落库快照执行同构归约与水合。

### 3. Canonical 6 类消息块、双审计与任务归一化
- **`CanonicalMessage`**：统一承载 `text`、`thinking`、`tool_call`、`tool_result`、`image`、`artifact_ref`。
- **双审计契约**：`TurnAuditRecord`（回合级耗时、Token、状态 `TurnAuditStatus`）与 `ToolAuditRecord`（工具级入参/输出脱敏摘要与 `ToolAuditStatus`）。
- **任务原语**：`normalize_task_status` / `normalizeTaskStatus`（严格校验 7 类标准 `TaskStatus`）与 `merge_task_record` / `mergeTaskRecord`（保证终态防回退与有序字段覆盖）。

### 4. 内联占位符契约
- 图表占位符：`[[chart:<chartId>]]`（`extract_chart_placeholders` / `strip_dangling_chart_placeholders`）。
- 通用交付物占位符：`[[artifact:<type>:<id>]]`（`ArtifactPlaceholder`、`extract_artifact_placeholders` / `strip_dangling_artifact_placeholders`）。

## 与上下游包的接缝契约

| 对接包 | 接缝边界与不变量 |
| --- | --- |
| `agent-llm` | `agent-llm` **不依赖** `agent-protocol`，仅通过 `coerce_llm_message` 鸭子类型兼容 `CanonicalMessage` 字典/实例 |
| `agent-core` | `ReconcileLoopKernel` 使用 `build_sse_frame` 生成强类型帧；由 `ToolSpec.is_hidden_in_ui` 填入 `StepStartPayload.hidden`；`done.telemetry` 输出 `phase` 与 `transitions` |
| `agent-runtime` | `AgentSessionService` 通过 `TurnFrameAccumulator` 聚合帧，提取 `done.telemetry.phase`/`transitions` 落盘为 `TurnSnapshot`，并依据 `TurnAuditRecord`/`ToolAuditRecord` 落库审计 |
| `agent-web-core` | `@tidaltolabs/agent-client` 解析 SSE v1 帧；`@tidaltolabs/agent-state` 在 `TurnViewState` 中归约并水合 `phase` / `transitions` 与 `hidden` / `isMeta` |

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