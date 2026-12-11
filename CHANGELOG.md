# CHANGELOG

## [0.2.0] - 2026-12-11

### 新增
- 将 SSE v1 标准事件类型由 13 类向后兼容扩展为 **17 类**：新增 `content_reset`（出口改写重置正文流）、`context_compacted`（长对话压缩通知）、`step_retry`（步骤规则自愈重试）与 `evidence_meta`（通用引用与 SQL 溯源元数据）；
- 为 `ThinkingDeltaPayload`、`StepStartPayload`、`StepEndPayload`、`EvidenceTablePayload`、`DonePayload` 补充向后兼容可选扩展字段（含子步骤透传、`argsSummary`/`resultSummary`、`rows` 对象行兼容与 `disambiguation_required` 结束原因），Python 与 TypeScript 双侧保持 100% 契约同源。

## [0.1.0] - 2026-12-10

### 新增
- 初始化 `tidaltolabs-agent-protocol`（Python）与 `@tidaltolabs/agent-protocol`（TypeScript）首个版本；
- 落地 Canonical 消息块、SSE v1 13 类事件帧、异步任务账本、HITL 确认载荷、遥测统计及 `[[chart:id]]` 占位符工具。
