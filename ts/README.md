# @tidaltolabs/agent-protocol

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](../LICENSE)

`TidaltoLabs/agent-kit` 的 TypeScript / JavaScript 端同源通信契约包，**零第三方运行时依赖**（纯 ESM + TypeScript 严格模式），提供 19 类 SSE v1 事件帧解析与序列化、12 态回合状态机校验、Canonical 消息模型、`TurnSnapshot` 状态快照、HITL 与审计类型，以及 `[[chart:<id>]]` / `[[artifact:<type>:<id>]]` 占位符工具。

## 安装

当前总仓统一预发布基准为 **`1.0.0-beta.8`**（发布于 npm `beta` dist-tag）：

```bash
# 推荐精确锁定对应批次预发布版本
pnpm add @tidaltolabs/agent-protocol@1.0.0-beta.8

# 或通过 npm beta 标签安装（推荐配合 @tidaltolabs/agent-client 与 @tidaltolabs/agent-state 使用）
pnpm add @tidaltolabs/agent-protocol@beta
```

## 快速上手

```ts
import {
  buildSseFrame,
  formatSseFrame,
  parseSseFrame,
  stripDanglingArtifactPlaceholders,
  stripDanglingChartPlaceholders,
  validateTransition,
  type CanonicalMessage,
  type ContentDeltaPayload,
  type TurnPhase
} from "@tidaltolabs/agent-protocol";

// 1. 构建与格式化标准 SSE v1 帧
const frameObj = buildSseFrame(1, "content_delta", {
  delta: "已完成指标归因：\n[[chart:sales_q4]] [[artifact:report:r1]]\n[[chart:ghost]]"
});
const raw = formatSseFrame(frameObj.event, frameObj.payload);

// 2. 解析并收窄联合负载
const parsed = parseSseFrame(raw);
if (parsed.event === "content_delta") {
  const payload = parsed.payload as ContentDeltaPayload;
  const cleanedChart = stripDanglingChartPlaceholders(payload.delta, ["sales_q4"]);
  // validArtifacts 支持传入 "report:r1" 或 "r1"
  const cleaned = stripDanglingArtifactPlaceholders(cleanedChart, ["report:r1"]);
  console.log(cleaned);
}

// 3. 校验 12 态状态机跃迁与构建 Canonical 消息
validateTransition("ingress", "route");
const phase: TurnPhase = "reconcile";
const msg: CanonicalMessage = {
  role: "assistant",
  blocks: [{ type: "text", text: `Current phase: ${phase}` }]
};
```

## 核心导出概览

- **SSE v1 帧与错误**：`ALLOWED_EVENTS`（19 类）、`SseEventType`、`SseEventPayload`、`SseEventFrame`、`buildSseFrame`、`parseSseFrame`、`formatSseFrame`、`ProtocolErrorCode`、`ProtocolValidationError`、`InvalidTransitionError`、19 类 `*Payload` 接口
- **12 态状态机**：`TURN_PHASES`、`TERMINAL_TURN_PHASES`、`ALLOWED_TRANSITIONS`、`TurnPhase`、`isTurnPhase`、`isAllowedTransition`、`validateTransition`
- **快照与步骤**：`TurnSnapshotStatus`、`TransitionRecord`、`SnapshotSubagentStepRecord`、`SnapshotStepRetryRecord`、`SnapshotStepRecord`、`CustomArtifactRecord`、`TurnSnapshot`
- **任务与 HITL**：`TaskStatus`、`HitlKind`、`HitlAction`、`HitlFieldType`、`GuardSource`、`normalizeTaskStatus`、`normalizeGuardSource`、`mergeTaskRecord`、`TurnUsage`、`ArtifactRef`、`AsyncTaskRecord`、`HitlOption`、`HitlFormField`、`HitlRequestPayload`、`HitlResolution`、`DecisionTelemetry`
- **消息与审计**：`MessageRole`、`ContentBlock`（6 类）、`CanonicalMessage`、`TurnAuditStatus`、`ToolAuditStatus`、`TurnAuditRecord`、`ToolAuditRecord`
- **占位符工具**：`ArtifactPlaceholder`、`extractChartPlaceholders`、`stripDanglingChartPlaceholders`、`extractArtifactPlaceholders`、`stripDanglingArtifactPlaceholders`

详细指南与字段契约请参阅：
- [使用指南](../docs/guide.md)
- [完整 API 参考](../docs/api-reference.md)
- [跨仓对接契约](../docs/integration.md)

## 本地验证

```bash
pnpm install --frozen-lockfile
pnpm run verify
```

## 开源协议

[Apache-2.0](../LICENSE)
