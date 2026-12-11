# CHANGELOG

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
