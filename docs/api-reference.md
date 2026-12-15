# agent-protocol 完整 API 与参数参考

本文档列出 `tidaltolabs-agent-protocol==1.0.0b8` 与 `@tidaltolabs/agent-protocol@1.0.0-beta.8` 的全量导出符号、字段定义、类型约束、默认值与校验异常。

> **命名提示**：Python 字段名使用 `snake_case`；序列化至 SSE / TypeScript 线缆自动映射为对应 `camelCase`（例如 `conversation_uid` <-> `conversationUid`）。

---

## 1. 错误码与异常类

| 错误码 (`ProtocolErrorCode`) | 触发条件 | Python 异常 | TypeScript 异常 |
|---|---|---|---|
| `UNKNOWN_EVENT_TYPE` | 事件名不在 19 类 `ALLOWED_EVENTS` 中 | `ProtocolValidationError(error_code, message)` | `new ProtocolValidationError(errorCode, message)` |
| `MISSING_SEQ` | `seq` 缺失、非正整数或布尔值 | `ProtocolValidationError` | `ProtocolValidationError` |
| `INVALID_JSON_PAYLOAD` | JSON 格式非法、缺失 `data:` 行、混入线缆 `snake_case` 或模型字段校验失败 | `ProtocolValidationError` | `ProtocolValidationError` |
| `INVALID_TRANSITION` | 非法阶段名称、终态外迁或不在 `ALLOWED_TRANSITIONS` 邻接表内的跃迁 | `InvalidTransitionError(from_phase, to_phase, message=...)` | `new InvalidTransitionError(fromPhase, toPhase, message?)` |

---

## 2. 12 态状态机常量与函数

### 2.1 `TURN_PHASES` 与 `TERMINAL_TURN_PHASES`

- **`TURN_PHASES`（共 12 个阶段）**：
  `('ingress', 'route', 'reconcile', 'call_llm', 'act_tools', 'exit_gate', 'synthesis', 'parked_hitl', 'finalize', 'done', 'failed', 'cancelled')`
- **`TERMINAL_TURN_PHASES`（共 4 个终态）**：
  `{'done', 'parked_hitl', 'cancelled', 'failed'}`

### 2.2 `ALLOWED_TRANSITIONS` 合法跃迁邻接表

| `from_phase` | 允许的 `to_phase` 集合 |
|---|---|
| `ingress` | `route`, `finalize`, `failed`, `cancelled` |
| `route` | `reconcile`, `parked_hitl`, `finalize`, `failed`, `cancelled` |
| `reconcile` | `call_llm`, `synthesis`, `finalize`, `failed`, `cancelled` |
| `call_llm` | `act_tools`, `exit_gate`, `finalize`, `failed`, `cancelled` |
| `act_tools` | `reconcile`, `parked_hitl`, `synthesis`, `finalize`, `failed`, `cancelled` |
| `exit_gate` | `reconcile`, `synthesis`, `finalize`, `failed`, `cancelled` |
| `synthesis` | `finalize`, `failed`, `cancelled` |
| `finalize` | `done`, `parked_hitl`, `failed`, `cancelled` |
| `done` / `parked_hitl` / `cancelled` / `failed` | `∅`（终态禁止任何出边） |

### 2.3 状态机校验函数

| Python 函数签名 | TypeScript 函数签名 | 说明 |
|---|---|---|
| `is_turn_phase(value: Any) -> TypeGuard[TurnPhase]` | `isTurnPhase(value: unknown): value is TurnPhase` | 判断值是否属于 12 个合法阶段 |
| `is_allowed_transition(from_phase: str, to_phase: str) -> bool` | `isAllowedTransition(fromPhase: string, toPhase: string): boolean` | 判断 `(from, to)` 是否允许跃迁 |
| `validate_transition(from_phase: str, to_phase: str) -> None` | `validateTransition(fromPhase: string, toPhase: string): void` | 校验跃迁，不合法抛出 `InvalidTransitionError` |

---

## 3. 19 类 SSE v1 事件帧函数与全量负载

### 3.1 帧构建/解析函数

| Python 签名 | TypeScript 签名 | 说明 |
|---|---|---|
| `build_sse_frame(seq: int, event_name: str, payload: Mapping[str, Any] \| BaseModel) -> SseEventFrame` | `buildSseFrame(seq: number, eventName: SseEventType, payload: Record<string, unknown>): SseEventFrame` | 零 JSON 字符串往返直接构造强类型事件帧对象（Py 端帧对象提供 `.to_sse()`） |
| `format_sse_frame(event_name: str, payload: Mapping[str, Any] \| BaseModel) -> str` | `formatSseFrame(eventName: SseEventType, payload: SsePayloadBase): string` | 校验并输出 `id: <seq>\nevent: <type>\ndata: <json>\n\n` |
| `parse_sse_frame(raw: str) -> SseEventFrame` | `parseSseFrame(raw: string): SseEventFrame` | 解析标准 SSE 文本帧并强校验字段与线缆 camelCase |

### 3.2 `SsePayloadBase` 与 19 类事件负载全表

所有 `*Payload` 均继承/扩展 `seq: int`（必填，`>= 1`）。

| 事件名 (`SseEventType`) | Payload 类 / 接口 | 字段列表与默认值 |
|---|---|---|
| `run_started` | `RunStartedPayload` | `run_id: str` (`min_length=1`, 必填)；`conversation_uid: str` (`min_length=1`, 必填)；`mode: str` (`min_length=1`, 必填)；`resumed_from_seq: int \| None = None` (`>= 0`) |
| `thinking_delta` | `ThinkingDeltaPayload` | `delta: str` (必填)；`step_id: str \| None = None`；`elapsed_ms: int \| None = None` (`>= 0`)；`done: bool = False` |
| `content_delta` | `ContentDeltaPayload` | `delta: str` (必填) |
| `content_reset` | `ContentResetPayload` | `reason: str \| None = None` |
| `context_compacted` | `ContextCompactedPayload` | `before_tokens: int` (`>= 0`, 必填)；`after_tokens: int` (`>= 0`, 必填)；`kept_messages: int = 0` (`>= 0`) |
| `step_start` | `StepStartPayload` | `step_id: str` (`min_length=1`)；`tool_name: str` (`min_length=1`)；`title: str` (`min_length=1`)；`stage: str \| None = None`；`step_index: int \| None = None` (`>= 0`)；`phase: str \| None = None`；`category: str \| None = None`；`tool_call_id: str \| None = None`；`args_summary: dict \| None = None`；`parent_step_id: str \| None = None`；`subagent_id: str \| None = None`；`subagent_title: str \| None = None`；`hidden: bool = False`；`is_meta: bool = False` |
| `step_retry` | `StepRetryPayload` | `step_id: str` (`min_length=1`)；`attempt: int` (`>= 1`)；`max_attempts: int` (`>= 1`)；`reason_code: str` (`min_length=1`)；`reason_text: str = ""`；`fix_hint: str = ""` |
| `step_end` | `StepEndPayload` | `step_id: str` (`min_length=1`)；`status: Literal['ok','error','cached','blocked','warn']`；`latency_ms: int` (`>= 0`)；`summary: str \| None = None`；`error_code: str \| None = None`；`ok: bool \| None = None`；`tool_call_id: str \| None = None`；`result_summary: dict \| None = None`；`masked: bool = False`；`parent_step_id: str \| None = None`；`subagent_id: str \| None = None`；`subagent_title: str \| None = None` |
| `subagent_step` | `SubagentStepPayload` | `parent_step_id: str` (`min_length=1`)；`subagent_id: str` (`min_length=1`)；`subagent_title: str` (`min_length=1`)；`step_id: str` (`min_length=1`)；`status: Literal['running','ok','error','cached','blocked','warn']`；`title: str` (`min_length=1`)；`step_index: int \| None = None` (`>= 0`)；`phase: str \| None = None`；`category: str \| None = None`；`summary: str \| None = None`；`tool_name: str \| None = None`；`latency_ms: int \| None = None` (`>= 0`)；`ok: bool \| None = None`；`error_code: str \| None = None`；`args_summary: dict \| None = None`；`result_summary: dict \| None = None` |
| `chart` | `ChartArtifactPayload` | `chart_id: str` (`min_length=1`)；`chart_type: str` (`min_length=1`)；`title: str`；`option: dict = {}`；`diagram_code: str \| None = None` |
| `custom_artifact` | `CustomArtifactPayload` | `artifact_id: str` (`min_length=1`)；`artifact_type: str` (`min_length=1`)；`title: str = ""`；`mode: Literal['replace','merge','append'] = 'replace'`；`data: dict = {}`；`schema_version: str \| None = None`；`metadata: dict = {}` |
| `evidence_table` | `EvidenceTablePayload` | `table_id: str` (`min_length=1`)；`title: str`；`columns: list[str]`；`rows: list[dict \| list]`；`total_rows: int` (`>= 0`)；`truncated: bool = False`；`export_ticket: str \| None = None`；`scope_code: str \| None = None`；`scope_name: str \| None = None`；`masked_columns: list[str] = []` |
| `evidence_meta` | `EvidenceMetaPayload` | `citations: list[dict] = []`；`sql_trace: dict \| None = None`；`metadata: dict = {}` |
| `hitl_request` | `HitlRequestEventPayload` | `request_id: str` (`min_length=1`)；`kind: HitlKind`；`prompt: str`；`entity_type: str \| None = None`；`options: list[HitlOption] = []`；`multi_select: bool = False`；`fields: list[HitlFormField] = []`；`initial_values: dict = {}`；`submit_label: str \| None = None`；`allow_custom_input: bool = True`；`custom_input_label: str \| None = None`；`custom_input_placeholder: str \| None = None`；`metadata: dict = {}` |
| `async_task_created` | `AsyncTaskCreatedPayload` | `task_uid: str` (`min_length=1`)；`task_type: str` (`min_length=1`)；`title: str`；`status: TaskStatus`；`summary_payload: dict = {}` |
| `async_task_updated` | `AsyncTaskUpdatedPayload` | `task_uid: str` (`min_length=1`)；`status: TaskStatus`；`stage: str \| None = None`；`progress_pct: int \| None = None` (`0..100`)；`artifact: ArtifactRef \| None = None`；`error_message: str \| None = None` |
| `phase_changed` | `PhaseChangedPayload` | `from_phase: TurnPhase`；`to_phase: TurnPhase`；`step: int = 0` (`>= 0`)；`reason: str = ""`；`is_subagent: bool = False`；`subagent_id: str \| None = None`；`timestamp_ms: int \| None = None` (`>= 0`)；`metadata: dict = {}` |
| `done` | `DonePayload` | `finish_reason: Literal['stop','max_steps','cancelled','hitl_paused','refused','disambiguation_required','circuit_breaker']`；`reason_detail: str \| None = None`；`usage: dict = {}`；`telemetry: dict \| None = None`；`total_ms: int \| None = None` (`>= 0`)；`total_steps: int \| None = None` (`>= 0`)；`audit_id: int \| None = None` (`>= 0`) |
| `error` | `ErrorPayload` | `error_code: str` (`min_length=1`)；`message: str`；`retryable: bool = False` |

---

## 4. 消息模型 (`messages.py` / `messages.ts`)

### 4.1 6 类 `ContentBlock`（基于 `type` 判别）

| 块类型 (`ContentBlock`) | `type` 字面量 | 字段与默认值 |
|---|---|---|
| `TextBlock` | `"text"` | `text: str` |
| `ThinkingBlock` | `"thinking"` | `thinking: str`；`signature: str \| None = None` |
| `ToolCallBlock` | `"tool_call"` | `call_id: str`；`name: str`；`arguments: dict = {}` |
| `ToolResultBlock` | `"tool_result"` | `call_id: str`；`name: str`；`content: str`；`is_error: bool = False` |
| `ImageBlock` | `"image"` | `url: str \| None = None`；`base64: str \| None = None`；`mime_type: str = "image/png"` |
| `ArtifactRefBlock` | `"artifact_ref"` | `task_uid: str`；`task_type: str`；`title: str`；`status: str` |

### 4.2 `CanonicalMessage`

- `id: str | None = None`
- `role: MessageRole`（`"system" | "user" | "assistant" | "tool"`）
- `blocks: list[ContentBlock] = []`
- `created_at: datetime | None = None`
- `metadata: dict[str, Any] = {}`
- 方法（Python）：`plain_text() -> str` —— 拼接消息内所有 `TextBlock.text`。

---

## 5. 回合快照与归约器 (`snapshot.py` / `snapshot.ts`)

### 5.1 `TurnSnapshot` 与嵌套记录

- `TurnSnapshotStatus`：`'idle' | 'streaming' | 'awaiting_hitl' | 'completed' | 'cancelled' | 'refused' | 'error'`
- `TransitionRecord`：`from_phase: TurnPhase`, `to_phase: TurnPhase`, `step: int = 0`, `reason: str = ""`, `timestamp_ms: int | None = None`, `metadata: dict = {}`
- `SnapshotSubagentStepRecord`：`step_id`, `subagent_id`, `subagent_title`, `title`, `status`, `step_index: int | None = None`, `phase: str | None = None`, `category: str | None = None`, `summary: str | None = None`, `tool_name: str | None = None`, `latency_ms: int | None = None`, `ok: bool | None = None`, `error_code: str | None = None`, `args_summary: dict | None = None`, `result_summary: dict | None = None`
- `SnapshotStepRetryRecord`：`attempt: int` (`>=1`), `max_attempts: int` (`>=1`), `reason_code: str`, `reason_text: str = ""`, `fix_hint: str = ""`
- `SnapshotStepRecord`：`step_id`, `tool_name`, `title`, `stage`, `step_index`, `phase`, `category`, `tool_call_id`, `parent_step_id`, `subagent_id`, `subagent_title`, `status = 'ok'`, `latency_ms = 0`, `ok`, `summary`, `error_code`, `args_summary`, `result_summary`, `masked = False`, `hidden = False`, `is_meta = False`, `retries: list[SnapshotStepRetryRecord] = []`, `subagent_steps: list[SnapshotSubagentStepRecord] = []`
- `CustomArtifactRecord`：`artifact_id`, `artifact_type`, `title = ""`, `data = {}`, `schema_version = None`, `metadata = {}`
- `TurnSnapshot`：`run_id`, `conversation_uid`, `mode = 'default'`, `status = 'completed'`, `finish_reason`, `reason_detail`, `thinking_text`, `thinking_elapsed_ms = 0`, `content`, `clean_content`, `steps`, `charts`, `custom_artifacts`, `evidence_tables`, `citations`, `sql_trace`, `evidence_meta`, `context_compacted`, `pending_hitl`, `tasks`, `usage`, `telemetry`, `total_ms`, `total_steps`, `error`, `phase`, `transitions`

### 5.2 `TurnFrameAccumulator`（Python）

| 成员 | 签名 | 说明 |
|---|---|---|
| `__init__` | `(*, run_id: str = "", conversation_uid: str = "", mode: str = "default", enforce_monotonic_seq: bool = True)` | 初始化归约器 |
| `last_seq` | `@property -> int` | 当前已处理的最大 `seq` |
| `content_text` | `@property -> str` | 当前累计正文 |
| `thinking_text` | `@property -> str` | 当前累计思考文本 |
| `apply` | `apply(frame: SseEventFrame) -> None` | 应用单条 SSE 事件帧更新内部状态 |
| `to_snapshot` | `to_snapshot() -> TurnSnapshot` | 导出当前回合的完整只读快照 |

---

## 6. HITL、异步任务与审计契约 (`tasks.py`, `audit.py`)

### 6.1 枚举与归一化函数

- `TaskStatus`：`('queued', 'running', 'succeeded', 'failed', 'cancelled', 'interrupted', 'expired')`
- `HitlKind`：`('clarification', 'disambiguation', 'approval', 'form')`
- `HitlAction`：`('confirm', 'revise', 'cancel')`
- `HitlFieldType`：`('text', 'textarea', 'number', 'select', 'multiselect', 'boolean', 'date')`
- `GuardSource`：`('rule', 'decision_model', 'llm_fallback', 'fail_open')`
- `normalize_task_status(value: str) -> TaskStatus` / TS `normalizeTaskStatus(raw: string): TaskStatus`
- `normalize_guard_source(value: Any) -> GuardSource | None` / TS `normalizeGuardSource(raw: unknown): GuardSource | null`
- `merge_task_record(prev: AsyncTaskRecord | None, patch: AsyncTaskCreatedPayload | AsyncTaskUpdatedPayload | AsyncTaskRecord) -> AsyncTaskRecord` / TS `mergeTaskRecord(...)` —— 按 `seq`/字段增量归并异步任务进度与交付物引用，防止终态倒退。

### 6.2 模型字段表

- **`HitlOption`**：`id: str` (`min_length=1`), `label: str`, `description: str | None = None`, `metadata: dict = {}`
- **`HitlFormField`**：`name: str`, `label: str`, `field_type: HitlFieldType = 'text'`, `required: bool = False`, `placeholder: str | None = None`, `default_value: Any = None`, `options: list[HitlOption] = []`, `allow_custom: bool = False`, `description: str | None = None`
- **`HitlRequestPayload`**：与 `HitlRequestEventPayload` 对称，但不包含 `seq`
- **`HitlResolution`**：`request_id: str`, `selected_option_id: str | None = None`, `selected_option_ids: list[str] = []`, `approved: bool | None = None`, `action: HitlAction | None = None`, `custom_input: str | None = None`, `payload: dict = {}`
- **`ArtifactRef`**：`artifact_uid`, `filename`, `mime_type`, `size_bytes (>=0)`, `storage_key`, `expires_at`, `download_url`
- **`AsyncTaskRecord`**：`task_uid`, `task_type`, `title`, `status: TaskStatus`, `stage`, `progress_pct (0..100, default 0)`, `conversation_uid`, `owner_id`, `worker_id`, `artifact`, `summary_payload`, `error_message`, `created_at`, `updated_at`
- **`TurnUsage`**：`prompt_tokens = 0`, `completion_tokens = 0`, `total_tokens = 0`, `cached_tokens = 0`, `cache_hit_pct: float | None = None`
- **`DecisionTelemetry`**：`system1_ready = False`, `guard_verdict = None`, `guard_source: GuardSource = 'fail_open'`, `guard_latency_ms = 0`, `model_slot = None`, `provider_id = None`, `llm_calls = 0`, `fast_lane_route = None`, `subagent_routing_mode = None`, `routed_packs = []`, `compacted_layers = []`, `breaker_tripped_scopes = []`
- **`TurnAuditRecord`**：`run_id`, `conversation_uid`, `user_id`, `principal = None`, `mode = 'default'`, `status: TurnAuditStatus = 'succeeded'`（`'succeeded'|'failed'|'cancelled'|'hitl_paused'|'refused'`）, `finish_reason`, `reason_detail`, `total_steps = 0`, `tool_call_count = 0`, `subagent_count = 0`, `latency_ms = 0`, `ttft_ms`, `prompt_tokens = 0`, `completion_tokens = 0`, `total_tokens = 0`, `cached_tokens = 0`, `model_slot`, `provider_id`, `system1_ready = False`, `guard_verdict`, `guard_source: GuardSource | None`, `guard_latency_ms = 0`, `fast_lane_route`, `compacted_layers = []`, `tripped_scopes = []`, `error_code = None`, `error_message = None`, `phase: TurnPhase | None = None`, `transition_count = 0`, `telemetry = {}`, `created_at = None`
- **`ToolAuditRecord`**：`audit_uid`, `run_id`, `conversation_uid`, `message_uid`, `user_id`, `mode = 'default'`, `step_id = ''`, `parent_step_id`, `subagent_id`, `phase = ''`, `tool_name`, `pack = 'core'`, `risk_level = 'read'`, `status: ToolAuditStatus = 'ok'`（`'ok'|'warn'|'error'|'cached'|'blocked'`）, `ok = True`, `masked = False`, `guard_passed`, `retry_count = 0`, `latency_ms = 0`, `error_code`, `reject_reason`, `args_summary = {}`, `result_summary = {}`, `metadata = {}`, `created_at = None`

---

## 7. 占位符工具 (`placeholders.py` / `placeholders.ts`)

| Python 签名 | TypeScript 签名 | 说明 |
|---|---|---|
| `ArtifactPlaceholder(artifact_type: str, artifact_id: str)` | `interface ArtifactPlaceholder { artifactType: string; artifactId: string }` | 自定义交付物锚点结构 |
| `extract_chart_placeholders(text: str) -> list[str]` | `extractChartPlaceholders(text: string): string[]` | 按出现顺序提取 `chart_id` |
| `strip_dangling_chart_placeholders(text: str, valid_chart_ids: Iterable[str]) -> str` | `stripDanglingChartPlaceholders(text: string, validChartIds: Iterable<string>): string` | 删除无对应载荷的 `[[chart:<id>]]` |
| `extract_artifact_placeholders(text: str) -> list[ArtifactPlaceholder]` | `extractArtifactPlaceholders(text: string): ArtifactPlaceholder[]` | 按出现顺序提取 `ArtifactPlaceholder` |
| `strip_dangling_artifact_placeholders(text: str, valid_artifacts: Iterable[str]) -> str` | `stripDanglingArtifactPlaceholders(text: string, validArtifacts: Iterable<string>): string` | 删除无对应载荷的 `[[artifact:<type>:<id>]]` |
