# CHANGELOG

## [1.5.1] - 2026-12-30

### 变更
- 随 `agent-kit v1.5.1` 全生态锁步发版对齐（本仓无协议破坏变更）。

## [1.5.0] - 2026-12-30

### 变更
- 随 `agent-kit v1.5.0` 全生态锁步发版对齐（本仓无协议破坏变更）。

## [1.4.1] - 2026-12-30

### 变更
- 全生态锁步统一对齐 `v1.4.1`（无功能代码改动）。

## [1.4.0] - 2026-12-30

### 变更
- 全 9 仓锁步统一升版至 `v1.4.0`，本仓契约与功能无改动、零破坏兼容。

## [1.3.2] - 2026-12-30

### 变更
- 全 9 仓锁步升版至 `1.3.2`（无功能代码改动）。

## [1.3.1] - 2026-12-30

### 版本同步
- 依 `TidaltoLabs/agent-kit` 全 9 仓锁步发版纪律，双端（PyPI `1.3.1` / npm `latest=1.3.1`）锁步对齐 `v1.3.1`（本仓无功能代码变更）。

## [1.3.0] - 2026-12-29

### 正式版切正说明（GA）
- 依 `TidaltoLabs/agent-kit` 全 9 仓锁步发版纪律，由 `v1.3.0-rc.2` **零业务逻辑差异**锁步切正发布正式版 **`1.3.0`**（PyPI `1.3.0` / npm `latest=1.3.0`）。
- 汇总 `v1.3.0-rc.1 ~ rc.2` 核心演进：
  - **可选 Checkpoint 溯源三字段（双端同步）**：在 `schema/protocol-v1.schema.json` 及 Python/TS 双端模型（`DecisionTelemetry`、`TurnSnapshot`、`TurnAuditRecord`、`RunStartedPayload`、`DonePayload`）中新增可选可空 `runtimeKey`、`checkpointId`、`checkpointSha`，并贯穿 `TurnFrameAccumulator` 补空；缺省省略保持与黄金夹具字节级零 diff。
  - **`AsyncTaskRecord` 双端可选溯源与 Pin-on-Ingress 合并语义**：新增可选可空 `runtimeKey`、`checkpointId`、`checkpointSha`（Python 字段名 `runtime_key` / `checkpoint_id` / `checkpoint_sha`），`merge_task_record` / `mergeTaskRecord` 接入防覆写、补空及终态冻结语义（TS 端仅在非空时写入键以保障存量对象零 diff）。

## [1.3.0-rc.2] - 2026-12-29

### 新增与改进
- **`AsyncTaskRecord` 新增可选 Checkpoint 溯源三字段（双端同步）**：在 Python 与 TypeScript `AsyncTaskRecord` 中新增可选可空 `runtimeKey`、`checkpointId`、`checkpointSha`（Python 字段名为 `runtime_key` / `checkpoint_id` / `checkpoint_sha`，camelCase alias 为 `runtimeKey` / `checkpointId` / `checkpointSha`），缺省省略保持黄金夹具字节级零 diff。
- **合并语义对齐 Pin-on-Ingress**：`merge_task_record` / `mergeTaskRecord` 接入上述三字段的防覆写、补空及终态冻结语义（TS 端仅在非空时写入键以保障存量对象零 diff），并补齐双端回归测试。
- 依 `TidaltoLabs/agent-kit` 全仓严格锁步纪律，双端（PyPI `1.3.0rc2` / npm `1.3.0-rc.2`）预发布对齐 `v1.3.0-rc.2`。

## [1.3.0-rc.1] - 2026-12-29

### 新增
- **可选 Checkpoint 溯源三字段（双端同步）**：在 `schema/protocol-v1.schema.json` 及 Python/TS 双端模型中新增可选可空 `runtimeKey`、`checkpointId`、`checkpointSha`（`DecisionTelemetry`、`TurnSnapshot`、`TurnAuditRecord`、`RunStartedPayload`、`DonePayload`），并贯穿 `TurnFrameAccumulator` 补空；缺省省略保持与 `v1.2.0` 黄金夹具字节级零 diff。
- 依 `TidaltoLabs/agent-kit` 全 9 仓 / 13 包严格锁步纪律，双端（PyPI `1.3.0rc1` / npm `1.3.0-rc.1`）预发布对齐 `v1.3.0-rc.1`。

## [1.2.0] - 2026-12-21

### 正式版切正说明（GA）
- 经两大生产业务宿主（`huanxi-menagement` 与 `big-data-project`）基于 `v1.2.0-rc.3` 联合复验并签字 **`Go for v1.2.0 GA`**，且通过 `agent-kit` `R07` 终局深度自审与三轮双路红队复审（**`PASS · 0 P0 / 0 P1`**），与 `v1.2.0-rc.3` **零业务逻辑差异**锁步切正发布正式版 `1.2.0`（PyPI `1.2.0` / npm `latest=1.2.0`）。
- 汇总 `v1.2.0-rc.1 ~ rc.3` 核心演进：双端统一 `ToolResultKind`（缺省省略 `resultKind` 保持零 diff）、随包跨语言 Golden Fixtures（Python `load_golden_fixtures` / TS `./fixtures/*`）、严格 `TurnUsage.cache_hit_pct` 与外部 `BaseModel` 线缆键名校验、发布脚本精确边界正则与 `__version__` 断言、npm 发布幂等跳过与 `--no-provenance` 回退。

## [1.2.0-rc.3] - 2026-12-21

### 问题修复与发布加固
- **收紧 `TurnUsage.cache_hit_pct` 类型校验（Python）**：`tasks.py` 前置校验器除拒收 `bool` 外，同步拒收非 `int | float` 类型（含数字字符串如 `"50.5"`），与 `$defs.DoneUsage` 严格对齐。
- **外部 `BaseModel` 线缆键名校验（Python）**：`events.py` `_coerce_and_validate_payload` 对非目标 `model_cls` 的外部 `BaseModel` 在 `model_dump(by_alias=True)` 后补充执行 `_reject_wire_snake_case` 与 `_validate_wire_nested_camel`，防止 `snake_case` 扩展键或嵌套键绕过校验。
- **发布脚本与 npm 工作流加固**：`.github/scripts/release_check.py` 收紧 CHANGELOG 节标题正则为精确版本边界（杜绝 `1.2.0` 误匹配 `## [1.2.0-rc.2]`），并新增 `python/src/tidaltolabs/agent_protocol/__init__.py` 中 `__version__` 与 Tag 映射 PEP 440 版本的一致性校验；`.github/workflows/release.yml` 对齐 `agent-web-core`，补充 `npm view` 幂等跳过与 Rekor 5xx `TLOG_CREATE_ENTRY_ERROR` `--no-provenance` 回退。
- 依 `TidaltoLabs/agent-kit` 全生态锁步发版纪律，双端（PyPI `1.2.0rc3` / npm `1.2.0-rc.3`）升版对齐 `v1.2.0-rc.3`。

## [1.2.0-rc.2] - 2026-12-21

### 版本同步
- 依 `TidaltoLabs/agent-kit` 全生态严格锁步发版纪律，双端（PyPI `1.2.0rc2` / npm `1.2.0-rc.2`）锁步对齐 `v1.2.0-rc.2`（本仓当轮无协议契约变更）。

## [1.2.0-rc.1] - 2026-12-20

### 新增与改进
- **统一 `ToolResultKind`（双端同步）**：新增 `TOOL_RESULT_KINDS`（`executed`、`hitl_waiting`、`hitl_sibling_skipped`、`cancelled`、`aborted`、`pairing_repaired`）与 `ToolResultKind` 类型；Python `ToolResultBlock` 新增可选 `result_kind: ToolResultKind | None = None`（wire alias `resultKind`，为 `None` 时 `model_dump(by_alias=True, exclude_none=True)` 严格不输出该键，保障存量序列化字节级零 diff）；TypeScript `ToolResultBlock` 同步新增 `resultKind?: ToolResultKind | null`。
- **随包跨语言 Golden Fixtures**：在 `fixtures/protocol-v1/` 纳入 `sse-events.json`（与总仓字节级一致），新增 `canonical-messages.json`（覆盖 `CanonicalMessage` 与全部 6 类 `ContentBlock` 及 `resultKind` 往返/省略/反例）与 `turn-snapshots.json`（覆盖多步工具、`evidence_table` `metadata`、`hitl_request`、`circuit_breaker` 失败态与 `done.usage.reasoningTokens`）。扩展 `scripts/sync-schema.mjs` 将夹具同步至 `python/src/tidaltolabs/agent_protocol/_fixtures/` 与 `ts/fixtures/` 并强化 `--check` 校验；Python 新增 `load_golden_fixtures` / `load_sse_golden_cases`（基于 `importlib.resources` 并含防路径穿越与深拷贝缓存隔离），TS 在 `package.json` 导出 `./fixtures/*` 且保持 `"sideEffects": false`。
- **扩展属性模糊测试（`O4`）**：Python（Hypothesis）与 TypeScript（fast-check）新增全 19 类 SSE v1 事件随机合法帧往返、`CanonicalMessage`/6 类 `ContentBlock`（含 `resultKind`）往返及合法阶段跃迁流不变式测试。

### 问题修复（R05 实查 P1）
- **禁止跨事件 `SsePayloadBase` 混入 `extra` 污染线缆帧（Python）**：`events.py` `_coerce_and_validate_payload` 拦截传入与目标 `event` 不匹配的 `SsePayloadBase` 实例并抛出 `ProtocolValidationError("INVALID_JSON_PAYLOAD", ...)`（仍兼容目标事件 `BaseModel`、非 `SsePayloadBase` 兼容模型及合法 `Mapping`）。
- **修复非 `failed` 终态下 `error` 帧误标步骤及提前封死后续 `done`（Python）**：`snapshot.py` `_apply_error` 在 `self._phase` 已处于 `parked_hitl` / `done` / `cancelled` 时，不再调用 `_finalize_running_steps("error")` 也不再置 `self._terminal_frame_seen = True`，避免吞没紧随其后的合法 `done(finishReason="hitl_paused")` 帧。
- **`TurnUsage` 校验严格对齐 `$defs.DoneUsage`（Python）**：`tasks.py` 中 `prompt_tokens`、`completion_tokens`、`total_tokens`、`cached_tokens`、`reasoning_tokens` 收紧为 `StrictInt = Field(default=0, ge=0)`，`cache_hit_pct` 收紧为非负且拒收 `bool` 的 `float | None`。

## [1.1.0] - 2026-12-20

### 正式版发布（GA）
- 经两大真实业务宿主（`huanxi-menagement` 与 `big-data-project`）基于 `v1.1.0-rc.3` 联合验收并签字确认 **`Go for v1.1.0 GA`**，正式由 `1.1.0-rc.3` 切正发布稳定版 `1.1.0`（PyPI `1.1.0` / npm `latest=1.1.0`）。
- 完整能力与破坏性变更汇总见下方 `1.1.0-rc.1`、`1.1.0-rc.2` 与 `1.1.0-rc.3` 条目；本切正提交零业务逻辑改动。

## [1.1.0-rc.3] - 2026-12-20

### 版本同步
- 依 `TidaltoLabs/agent-kit` 全生态严格锁步发版纪律，双端（PyPI `1.1.0rc3` / npm `1.1.0-rc.3`）随 `v1.1.0-rc.3` 统一升版对齐双宿主反馈修复基线（无契约变更）。

## [1.1.0-rc.2] - 2026-12-20

### 加固与改进
- **`HitlResolution` 对称矛盾校验（Python）**：为 `HitlResolution` 新增 `@model_validator(mode="after")`，与 `HitlResolutionBody` 保持完全对称；拦截 `action in ("cancel", "revise")` 且 `approved is True`，以及 `action == "confirm"` 且 `approved is False` 的矛盾载荷，统一抛出中文 `ValueError`（由 Pydantic 封装为 `ValidationError`）。
- **`EvidenceTablePayload` / `EvidenceMetaPayload` 元数据泛型增强（TypeScript）**：为两类载荷接口增加可选默认泛型 `<TMeta extends Record<string, unknown> = Record<string, unknown>>`，`metadata` 字段类型收窄为 `Readonly<TMeta>`，无泛型消费保持 100% 向后兼容。

## [1.1.0-rc.1] - 2026-12-19

### 破坏性变更
- **移除 BI 私有硬字段（收敛至通用 `metadata`）**：
  - `EvidenceTablePayload` 移除 `scopeCode`、`scopeName`、`exportTicket`，新增 `metadata: dict[str, Any]` / `metadata?: Record<string, unknown>`；
  - `EvidenceMetaPayload` 移除 `sqlTrace`（保留 `citations` 与 `metadata`）；
  - `TurnSnapshot` 与 `TurnFrameAccumulator` 移除 `sql_trace` / `sqlTrace`；
- **SSE 帧解析与序列化严格对齐 WHATWG §9.2.6 与有限 JSON**：
  - `parse_sse_frame` / `parseSseFrame` 严格剥离可选前导 BOM、统一 CRLF/独立 CR、忽略注释行、按首个冒号仅剥单个 U+0020 空格（双空格 `event:` 触发 `UNKNOWN_EVENT_TYPE`），并强制校验 `id:` 存在时与 `seq` 严格相等；
  - 双端拒绝 `NaN`/`Infinity`/`-Infinity`、循环引用及非有限浮点数溢出（如 `1e999`）；`TurnUsage.cache_hit_pct` 启用 `allow_inf_nan=False`；
- **统一日期时间与异常语义**：
  - 新增 `IsoDateTime` 强校验（拒绝 `int`/`float`/`bool`/纯数字串时间戳与非法公历日期），规范化输出微秒去尾零且 `+00:00`/`-00:00` 统一输出 `Z`；
  - `normalize_task_status` / `normalizeTaskStatus` 与 `merge_task_record` / `mergeTaskRecord` 统一抛出 `ProtocolValidationError("INVALID_JSON_PAYLOAD", ...)`；`merge_task_record` / `mergeTaskRecord` 拒绝非字符串 `taskUid`；`normalize_guard_source` 拒绝非字符串输入并返回 `None`；
  - Python `build_sse_frame` / `format_sse_frame` 对原始 `Mapping` 字典输入对称拒收 `snake_case` 键（直接传入强类型 `BaseModel` 实例仍允许 Python 字段名）；
- **`TurnFrameAccumulator` 跃迁与终态收敛加固**：
  - 校验 `phase_changed` 跃迁合法性与连续性（新增 `strict_transitions=False` 参数）；`phase` 进入终态后阻断 `run_started`/`hitl_request`/`content_delta` 等非终态帧改写状态与内容，仅放行同终态 `done`/`error` 收敛与异步任务更新；重复 `step_start` 清理 `retries` 与 `subagent_steps`；`subagent_step` 改为按 `(subagent_id, step_id)` 联合键匹配；`citations` 按 JSON 签名去重增量合并；终态 `done`/`error` 与既定 `phase` 对齐，杜绝分裂快照。

### 新增与改进
- **跨语言单一事实源 JSON Schema**：新增 `schema/protocol-v1.schema.json`（Draft 2020-12，`x-protocolVersion: "1.1.0"`）与 `scripts/sync-schema.mjs` 同步脚本，生成随包分发的 `python/src/tidaltolabs/agent_protocol/_schema.json` 与浏览器兼容 `ts/src/_schema.generated.ts`；TS 端切换为 Schema 驱动校验归一化器，双端常量集合统一从 Schema 派生；
- **持久化消息模型前向兼容**：`CanonicalMessage` 与 6 个 `ContentBlock` 子类改继 `PersistedProtocolModel`（`extra="ignore"`）；
- **同终态防倒退保护**：`merge_task_record` / `mergeTaskRecord` 对同终态重放锁定 `succeeded` 进度为 100、其余取 `max(prev, pct)`、非空字段冻结并仅允许补填缺值与 `summaryPayload` 缺键；
- **占位符清理无副作用保留**：`strip_dangling_*_placeholders` 仅在实际删除悬空占位符时折叠空行并去首尾空白；
- **新增导出**：Python 新增导出 `FINISH_REASONS`、`FinishReason`、`GUARD_SOURCES`、`IsoDateTime`、`TASK_STATUSES`、`TERMINAL_TASK_STATUSES`；TS 新增导出 `FINISH_REASONS`、`FinishReason`、`TASK_STATUSES`、`TERMINAL_TASK_STATUSES`、`GUARD_SOURCES`。
- **M34a 契约加固、判别联合与模块拆分**：
  - **TypeScript 19 联判别联合与 `readonly` 收紧**：`SseEventFrame` 重构为基于 `SseEventPayloadMap` 的 19 联判别联合（支持 `switch (frame.event)` 精确收窄 `frame.payload`），`buildSseFrame`/`formatSseFrame` 补充泛型重载，全部公开帧/快照/消息块/任务/审计接口补齐 `readonly` 与 `readonly T[]`；新增 `citationSignature`/`mergeCitations` 纯函数对齐 Python 去重追加策略；
  - **Schema/Py/TS 字段补齐**：`HitlFormField` 新增非可空对象字段 `metadata`（防止 `rows` 等 UI 扩展元数据被 `extra="ignore"` 静默剥离）；新增 `$defs.DoneUsage` 并在 `TurnUsage`、`TurnAuditRecord`、`done.usage` 补齐可选非负整数 `reasoningTokens`（Python `reasoning_tokens` / wire `reasoningTokens`，严拒负数、布尔与 `snake_case`）；`ThinkingDeltaPayload` 与 `ToolCallBlock` 补齐可选 `signature` 透传字段；
  - **跨端归约语义统一（P0-E）**：`TurnFrameAccumulator` 将非终态下的 `done(finishReason="circuit_breaker")` 统一收敛为 `phase="failed"` / `status="error"` 并严格坚守终态单调保护（已进入 `done`/`cancelled`/`failed`/`parked_hitl` 后不被后续 `done` 反向覆写，且 `phase="failed"` 或 `circuit_breaker` 终态下残余 `running` 步骤均标为 `"error"`）；重复 `step_start` 帧统一为保留既有 `retries`、`subagent_steps` 及本次未提供的关系标识字段；移除 `snapshot.py` 中两处不可达的 `if self._status == "idle"` 死分支；`SseEventFrame.model_validate(dict)` 增加按 `event` 精准派发校验；双端 `citationSignature`/`_citation_signature` 严格拦截 `NaN`/`Infinity`/循环引用/`undefined`；
  - **超长模块拆分**：Python `events.py` 拆分为 `_wire.py`、`event_payloads.py`、`events.py`（消除 `build_sse_frame`/`format_sse_frame` 校验样板重复）；`snapshot.py` 拆分为 `snapshot_models.py`、`snapshot.py`；TS `events.ts` 拆分为 `event-types.ts`、`_schema-validator.ts`、`events.ts`；全部业务源码均 `< 500 LOC` 且保持公开导出完全兼容。
- **M37-Fix 盲审 P1 精准修复**：
  - Python `SseEventFrame.model_validate`（`_dispatch_payload_by_event`）同步执行 `_assert_json_finite`、`_reject_wire_snake_case` 与 `_validate_wire_nested_camel`，阻断 `snake_case` 与非有限浮点数绕过校验；
  - Python `TurnFrameAccumulator._apply_done` 将 `TERMINAL_TURN_PHASES` 保护提前至元信息赋值之前，进入终态后收到迟到 `done` 帧仅按需补空，不覆写既有 `finish_reason`/`reason_detail`/`usage`/`telemetry`/`total_ms`/`total_steps`，与 TS `turn-reducer.ts` 完全对称；
  - TS `_schema-validator.ts` 修复组合 Schema 语义：`anyOf` 改为真正的 `some` 分支尝试（含 `null` 分支放行）；`isNullableSchema` 补齐 `oneOf`/`allOf`/`$ref` 与同级约束判断；`required` 且可空字段值为 `null` 时放行并保留 `null`；`allOf`/组合分支结合同级约束时使用原始输入校验以防提前裁剪未知键漏拦 `additionalProperties: false`；显式 `additionalProperties: false` 严格优先于 `x-extraPolicy: "allow"`；
  - `scripts/contract-check.mjs` 的 `isNullableSchema` 同步补齐 `oneOf`/`allOf`/`$ref`，`matchesSchemaNode` 不再在 `$ref`/`anyOf`/`enum` 提前返回跳过同级约束，并支持 `required` 独立触发对象校验；`matchesSchemaObject` 支持同级 `allOf`/`oneOf`/`anyOf`。

## [1.0.0] - 2026-12-19

- **正式版 GA 发布**：全 8 仓锁步升版至 `1.0.0`（PyPI `1.0.0` / npm `latest: 1.0.0`），冻结 SSE v1 19 帧与 LT 12 态公开契约及 `"sideEffects": false`。

## [1.0.0-rc.3] - 2026-12-19

- 全 8 仓锁步对齐 `v1.0.0-rc.3`（PyPI `1.0.0rc3` / npm `1.0.0-rc.3` on `rc`）。

## [1.0.0-rc.2] - 2026-12-19

- 锁步升版至 `1.0.0-rc.2`（PyPI `1.0.0rc2` / npm `1.0.0-rc.2`），对齐全 8 仓 RC2 基线。

## [1.0.0-rc.1] - 2026-12-18

- 为 `@tidaltolabs/agent-protocol` 补齐 `"sideEffects": false` 声明，优化打包器 Tree-shaking 体积；
- 全仓进入 `v1.0.0-rc.1` 公开 API 冻结期（PyPI `1.0.0rc1` / npm `1.0.0-rc.1` 写入 `rc` dist-tag）。

## [1.0.0-beta.12] - 2026-12-18

### 版本同步
- 依 `TidaltoLabs/agent-kit` 全生态严格锁步发版纪律，双端（PyPI `1.0.0b12` / npm `1.0.0-beta.12`）随 `v1.0.0-beta.12` 统一升版对齐（无契约破坏性变更）。

## [1.0.0-beta.11] - 2026-12-17

### 版本同步
- 依 `TidaltoLabs/agent-kit` 全生态严格锁步发版纪律，双端（PyPI `1.0.0b11` / npm `1.0.0-beta.11`）随 `v1.0.0-beta.11` 统一升版对齐（无契约破坏性变更）。

## [1.0.0-beta.10] - 2026-12-17

### 版本同步
- 依 `TidaltoLabs/agent-kit` 全生态严格锁步发版纪律，双端（PyPI `1.0.0b10` / npm `1.0.0-beta.10`）随 `v1.0.0-beta.10` 统一升版对齐（无契约破坏性变更）。

## [1.0.0-beta.9] - 2026-12-17

### 版本同步
- 依 `TidaltoLabs/agent-kit` 全生态严格锁步发版纪律，双端（PyPI `1.0.0b9` / npm `1.0.0-beta.9`）随 `v1.0.0-beta.9` 统一升版对齐。

## [1.0.0-beta.8] - 2026-12-15

### 新增与对齐
- **Depth=0/1 步骤主从同构扩展**：Python 与 TypeScript 双端 `SubagentStepPayload` 及 `SnapshotSubagentStepRecord` 同步增补可选字段 `stepIndex`、`phase`、`category`、`resultSummary`；
- **`TurnFrameAccumulator` 增量保留**：归约同一 `stepId` 的多帧 `subagent_step` 时，对 `stepIndex` / `phase` / `category` / `resultSummary` 执行非空增量合并不互覆；TS 端同步严禁 `step_index` / `result_summary` 等 `snake_case` wire 键并补充黄金契约测试。

## [1.0.0-beta.6] - 2026-12-14

### 架构清扫与破坏性变更（RC 预冻结）
- **删除 0.x 历史兼容与双轨垫片**：
  - `EvidenceTablePayload` 删除旧域别名 `spaceCode` / `spaceName` / `tables` 及 Python 只读兼容属性；
  - 删除 `promote_hitl_fields()` 及双端 `metadata.candidates` / `metadata.entityType` 自动升格逻辑；
  - `GuardSource` 移除 8 个 0.x 别名，仅接受标准 4 枚举（`rule` / `decision_model` / `llm_fallback` / `fail_open`）；`TaskStatus` 移除 `"pending"` 别名并统一双端非法值抛错语义；
  - TS 解析器移除 `is_meta` / `tool_name` / `field_type` / `allow_custom_input` 等零散 `snake_case` 线缆补丁，确立 SSE v1 线缆严格 `camelCase`；
- **契约补齐与双端对称**：
  - `SnapshotStepRecord`（Py + TS）补齐 `toolCallId`、`parentStepId`、`subagentId`、`subagentTitle` 并打通 `TurnFrameAccumulator`；
  - 新增并统一导出双端 `HitlResolution` 模型与 Python `ProtocolErrorCode`；补齐 `StrictInt` / `StrictBool` 严格校验及 `format_sse_frame` `Mapping` 入参。

## [1.0.0-beta.4] - 2026-12-13

### 新增与加固
- **多轮 HITL 强制自定义输入契约（C17）**：Python 与 TypeScript 双端 `HitlRequestPayload` 新增 `allow_custom_input: bool = True` / `allowCustomInput`、`custom_input_label` / `customInputLabel` 与 `custom_input_placeholder` / `customInputPlaceholder`；`HitlFormField` 新增 `allow_custom: bool = False` / `allowCustom`；双端同步新增 `HitlAction = "confirm" | "revise" | "cancel"`；
- **状态与任务终态加固**：`TaskStatus` 补充 `"expired"`，终态集合收敛 5 终态（`succeeded`/`failed`/`cancelled`/`interrupted`/`expired`）并强化终态单调保护；`SubagentStepPayload` 支持 `status="warn"`；双端新增同源 `normalize_guard_source()` / `normalizeGuardSource()`；
- **快照累加器修复**：`TurnFrameAccumulator` 终态收敛残余 `running` 步骤、修复 `hitl_request` 与 `phase_changed` 竞态倒退，支持 `enforce_monotonic_seq=False` 宽松历史回放，重复 `step_start` 同步清零旧终态字段并保持 `latency_ms=0`。

## [1.0.0-beta.3] - 2026-12-13

### 发布与工程基线
- 随 `TidaltoLabs/agent-kit` 全生态统一发布 `v1.0.0-beta.3`（PEP 440 `1.0.0b3` / npm `1.0.0-beta.3`），功能与协议契约与 `v1.0.0-beta.2` 保持一致；
- CI `release.yml` 显式开启 PyPI OIDC PEP 740 `attestations: true`，并为 wheel 隔离烟雾测试增加 `--refresh`。

## [1.0.0-beta.2] - 2026-12-13

### 新增与改进
- **第 19 类实时状态机跃迁事件 `phase_changed`（Py + TS）**：双端新增 `PhaseChangedPayload` 并纳入 `ALLOWED_EVENTS` / `SseEventType`，支持运行期实时推送 `fromPhase` / `toPhase` / `step` / `reason` / `isSubagent` / `subagentId`，同时保持 `done.telemetry` 兜底兼容；
- **12 态真 LT 状态机闭环与白名单校验**：`TurnPhase` 新增第 12 态 `"synthesis"`，双端导出 `ALLOWED_TRANSITIONS`、`is_allowed_transition()` / `isAllowedTransition()`、`validate_transition()` / `validateTransition()` 及运行时校验守卫 `is_turn_phase()` / `isTurnPhase()`；
- **`TurnAuditStatus("refused")`、`AsyncTaskRecord` 多租户字段与累加器/校验对齐**：`TurnAuditStatus` 补充 `"refused"`，`TurnAuditRecord` 新增 `phase` 与 `transition_count` / `transitionCount`；`AsyncTaskRecord` 新增 `owner_id` / `ownerId` 与 `worker_id` / `workerId`；`merge_task_record()` 对终态迟到活跃帧冻结终态字段；`TurnFrameAccumulator` 原生实时归约 `phase_changed` 并支持以 `phase="failed"` 归约 `error` 帧；Python 与 TS 双端载荷全面收紧 `StrictInt` / `StrictBool` 严格类型校验并扩展负向黄金契约夹具。

## [1.0.0-beta.1] - 2026-12-13

### 新增与改进
- **Level-Triggered 状态机跃迁标准契约**：Python 与 TypeScript 双端同步新增 `TurnPhase`（`ingress` / `route` / `reconcile` / `call_llm` / `act_tools` / `exit_gate` / `parked_hitl` / `finalize` / `done` / `failed` / `cancelled`）与 `TransitionRecord` 跃迁记录模型，并在 `TurnSnapshot` 增量补充可选 `phase` 与 `transitions` 字段（100% 兼容既有 SSE v1 事件帧与快照）；
- **标准预发布流水线支持**：发版校验脚本与 GitHub Actions Workflow 支持 `vX.Y.Z-(alpha|beta|rc).N`（Python 对应 PEP 440 `1.0.0b1`，npm 自动带 `--tag beta` 发布且标记 GitHub Prerelease）。

## [0.5.1] - 2026-12-13

### 新增与改进
- **`TurnSnapshot` / `SnapshotStepRecord` 透传补全**：Python `TurnFrameAccumulator` 与双端 `SnapshotStepRecord` 同步保留 `hidden` 与 `is_meta` / `isMeta` 字段，确保历史快照回放与实时流展示策略 100% 一致；
- **`SubagentStepPayload` 明细扩展**：Python 与 TypeScript 双端（含 `SnapshotSubagentStepRecord`）新增可选字段 `tool_name` / `toolName`、`latency_ms` / `latencyMs`、`ok`、`error_code` / `errorCode` 与 `args_summary` / `argsSummary`，并支持累加更新不覆盖先前的参数摘要。

## [0.5.0] - 2026-12-13

### 新增与改进
- **`StepStartPayload` 终端展示契约扩展**：Python 与 TypeScript 双端新增可选布尔字段 `hidden` 与 `is_meta` / `isMeta`（默认 `False`，100% 向后兼容），支持上层 UI 与 IM 过程卡片统一隐藏内部探测或渐进披露元工具步骤；
- **黄金契约夹具与对称校验**：在 TypeScript 端校验中支持 `isMeta` / `is_meta` 布尔归一化与强类型校验，同步扩充 `protocol-v1` 黄金用例并完成双端一致验证。

## [0.4.0] - 2026-12-11

### 新增与改进
- **第 18 类标准 SSE v1 事件 `custom_artifact` 与内联锚点**：支持向前端推送任意开放式交互交付物（Canvas、Code Diff、导图、表单预览等），支持 `replace` / `merge` / `append` 三种增量更新模式，并双端新增 `extract_artifact_placeholders` / `strip_dangling_artifact_placeholders`；
- **流式↔历史落库同构快照 `TurnSnapshot` 与 Python `TurnFrameAccumulator`**：单轮完整状态（思考耗时、步骤树与重试、子代理步骤、图表、自定义交付物、证据表、挂起 HITL、Token 与遥测）可在服务端无损落库并在前端一键水合回放；
- **结构化动态表单与多选 HITL**：`HitlRequestPayload` 与 `HitlRequestEventPayload` 新增 `fields`（`HitlFormField`）、`multiSelect`、`initialValues` 与 `submitLabel`；
- **标准化可观测审计契约**：双端新增 `TurnAuditRecord` 与 `ToolAuditRecord`，统一约束单轮决策遥测、TTFT、缓存命中率、工具/Subagent 调用链与越权脱敏审计结构。

## [0.3.0] - 2026-12-11

### 新增与改进
- **HITL 扁平化与 4 类交互扩展**：`HitlKind` 正式纳入 `disambiguation`（`clarification | disambiguation | approval | form`），新增顶层 `entityType` 字段；输入兼容自动将遗留 `metadata.candidates` 升格为顶层 `options[]`；
- **通用域标识与去嵌套**：`EvidenceTablePayload` 以 `scopeCode`/`scopeName` 替代领域词汇 `spaceCode`/`spaceName`（保留输入别名兼容归一化），并移除自嵌套 `tables` 字段，统一单帧单表；
- **熔断终态与任务收敛**：`DonePayload.finishReason` 纳入 `circuit_breaker` 并新增扁平 `reasonDetail`；`TaskStatus` 自动将 `pending` 归一为 `queued`，并新增双端同源 `merge_task_record` / `mergeTaskRecord`（保留已有字段且拦截终态后迟到的活跃状态回退）；
- **零往返序列化与双端对称强校验**：Python 新增 `build_sse_frame` 与 `SseEventFrame.to_sse()` 消除双重 JSON 往返；TypeScript `parseSseFrame` 补齐 17 类事件的必填字段与枚举对称强校验。

## [0.2.0] - 2026-12-11

### 新增
- 将 SSE v1 标准事件类型由 13 类向后兼容扩展为 **17 类**：新增 `content_reset`（出口改写重置正文流）、`context_compacted`（长对话压缩通知）、`step_retry`（步骤规则自愈重试）与 `evidence_meta`（通用引用与 SQL 溯源元数据）；
- 为 `ThinkingDeltaPayload`、`StepStartPayload`、`StepEndPayload`、`EvidenceTablePayload`、`DonePayload` 补充向后兼容可选扩展字段（含子步骤透传、`argsSummary`/`resultSummary`、`rows` 对象行兼容与 `disambiguation_required` 结束原因），Python 与 TypeScript 双侧保持 100% 契约同源。

## [0.1.0] - 2026-12-10

### 新增
- 初始化 `tidaltolabs-agent-protocol`（Python）与 `@tidaltolabs/agent-protocol`（TypeScript）首个版本；
- 落地 Canonical 消息块、SSE v1 13 类事件帧、异步任务账本、HITL 确认载荷、遥测统计及 `[[chart:id]]` 占位符工具。
