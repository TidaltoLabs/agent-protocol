# agent-protocol 跨仓对接与集成契约

`agent-protocol` 作为 L0 同源协议层，连接了 `agent-kit` 内部所有上下游子仓与业务宿主应用。本文档梳理各仓如何消费本包，以及 `1.0.0b8` / `1.0.0-beta.8` 中的破坏性边界对齐说明。

---

## 1. 上下游协作拓扑

```mermaid
flowchart LR
    AP["agent-protocol (Py / TS L0 唯一真相源)"]
    AC["agent-core (12 态 ReconcileLoopKernel)"]
    AR["agent-runtime (Redis SSE Broker / FastAPI / PG 审计)"]
    PL["agent-plugins (HITL / Excel / Report / PDF / Task)"]
    WC["agent-web-core (agent-client + agent-state)"]
    HOST["业务宿主前端 (Vue / React)"]

    AC -- "校验 validate_transition / 发射 build_sse_frame" --> AP
    AR -- "缓冲 SseEventFrame / 归约 TurnSnapshot / 落库 TurnAuditRecord" --> AP
    PL -- "产出 HitlRequestPayload / AsyncTaskRecord / CustomArtifact" --> AP
    WC -- "parseSseFrame -> reduceTurnFrame -> TurnSnapshot" --> AP
    HOST -- "渲染 TurnSnapshot 与 HitlForm" --> WC
```

---

## 2. 分仓对接明细

### 2.1 与 `agent-core`（L1 内核）对接

- **状态机单一真源**：`agent-core` 的 `ReconcileLoopKernel` 与 `SubagentRunner` 严禁自建独立转换表，全部调用 `agent_protocol.validate_transition(from_phase, to_phase)` 驱动阶段跳转，并在每次跃迁实时发射第 19 类事件 `phase_changed`。
- **工具前缀与子代理事件投影**：主/从工具执行时通过 `StepStartPayload`、`StepEndPayload` 与 `SubagentStepPayload`（已包含 `step_index`、`phase`、`category`、`result_summary` 原生 4 字段）向前端透传结构化遥测，避免前端维护二次补丁映射。
- **回合归约**：内核可外接 `TurnFrameAccumulator`，在回合结束或暂停 HITL 时将事件流实时归约为 `TurnSnapshot` 供审计或持久化。

### 2.2 与 `agent-runtime`（L1 运行时）对接

- **SSE 断点续传与 Redis 缓冲**：`RedisStreamBroker` 与 `InMemoryStreamBroker` 通过 `format_sse_frame` / `parse_sse_frame` 处理帧序号 `seq`，配合浏览器断线重连携带 `afterSeq` / `Last-Event-ID` 时发射带 `resumed_from_seq` 的 `run_started` 帧。
- **审计与任务落库**：
  - `TurnAuditRecord`、`ToolAuditRecord` 直接对接关系型表记录，其中 `guard_source` 强制规范化为 `'rule' | 'decision_model' | 'llm_fallback' | 'fail_open'`；
  - `AsyncTaskRecord` 及其内部 `ArtifactRef` 对接异步后台任务轮询接口与对象/本地文件存储。
- **消息转换**：`TurnSnapshot` 与 `CanonicalMessage` 之间可无损序列化入 PostgreSQL/SQLite JSONB（通过 `PersistedProtocolModel` 容忍历史字段）。

### 2.3 与 `agent-plugins`（L2 官方能力插件）对接

- **人机协同（`hitl_confirm`）**：`MultiRoundHitlConfirmHook` 消费与产出标准 `HitlRequestPayload`、`HitlFormField`（7 种控件类型）、`HitlOption` 与 `HitlResolution`（含 `confirm` / `revise` / `cancel` 三态动作）。
- **自定义交付物（`report` / `pdf`）**：研报大纲与审校载荷使用 `custom_artifact` 事件（支持 `replace` / `merge` / `append` 增量模式），正文锚定 `[[artifact:<type>:<id>]]`。
- **异步任务与证据表（`excel` / `scheduler`）**：导出任务通过 `async_task_created` / `async_task_updated` 上报进度与 `ArtifactRef`；单张预览证据表逐表发射 `evidence_table` 帧。

### 2.4 与 `agent-web-core`（TS L1 无头前端 SDK）对接

- **`@tidaltolabs/agent-client`**：消费 `parseSseFrame` 与 `ALLOWED_EVENTS` 解析服务端 SSE 流，校验 `seq` 单调性并把强类型 `SseEventFrame` 送入归约器。
- **`@tidaltolabs/agent-state`**：其 `reduceTurnFrame` 是 Python `TurnFrameAccumulator.apply` 的逐帧镜像实现，产出字段完全一致的 TS `TurnSnapshot`；`audit-steps.ts` 与 `hitl-form.ts` 直接消费 `SnapshotSubagentStepRecord`（含 `stepIndex`/`phase`/`category`/`resultSummary`）和 `HitlRequestPayload` / `HitlResolution`。

---

## 3. 自 1.0.0-beta.6 / 1.0.0b8 起的硬性协议边界

接入方从早先 Beta 版本升级至 `1.0.0b8` / `1.0.0-beta.8` 时，需确保下列已清理的旧协议字段不再出现在线上线缆中：

1. **`EvidenceTablePayload` 不再嵌套 `tables` 列表**：每次必须单表发射单帧 `evidence_table`（按 `tableId` 区分）。
2. **`HitlRequestEventPayload` 移除 `metadata.candidates`**：选项统一置于顶层 `options: HitlOption[]`。
3. **`TaskStatus` 不再接受 `"pending"`**：统一为 `"queued"`（或经 `normalize_task_status` 转换在宿主边界适配）。
4. **`GuardSource` 移除历史别名**：仅允许 `'rule' | 'decision_model' | 'llm_fallback' | 'fail_open'`（原 `'d3'` / `'fast_path'` / `'llm'` 等旧值必须在宿主入口映射）。
5. **SSE 线缆严禁 `snake_case`**：服务端发出的 JSON 键必须为 `camelCase`（使用 `build_sse_frame` / `format_sse_frame` 即可自动满足）。
