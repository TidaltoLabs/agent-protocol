# @tidaltolabs/agent-protocol

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

`TidaltoLabs/agent-kit` 的 TypeScript / Node 端同源通信契约包，零第三方运行时依赖，提供强类型 SSE v1（18 类）事件帧解析/序列化、Canonical 消息模型、`TurnPhase`/`TransitionRecord`/`TurnSnapshot` 状态机快照与审计类型，以及 `[[chart:id]]` / `[[artifact:type:id]]` 占位符处理工具。

## 安装

当前 `latest` 稳定线为 `0.5.1`，`v1.0.0-beta.1` 发布于 npm `beta` dist-tag：

```bash
# 安装 1.0.0-beta.1 预发布版（推荐配合 @tidaltolabs/agent-state@beta 使用）
pnpm add @tidaltolabs/agent-protocol@beta
# 或精确锁定版本
pnpm add @tidaltolabs/agent-protocol@1.0.0-beta.1
```

## 快速上手

```ts
import {
  formatSseFrame,
  parseSseFrame,
  stripDanglingArtifactPlaceholders,
  stripDanglingChartPlaceholders,
  type CanonicalMessage,
  type ContentDeltaPayload,
  type TurnPhase
} from "@tidaltolabs/agent-protocol";

const raw = formatSseFrame("content_delta", {
  seq: 1,
  delta: "已完成指标归因：\n[[chart:sales_q4]] [[artifact:report:r1]]\n[[chart:ghost]]"
});

const frame = parseSseFrame(raw);
if (frame.event === "content_delta") {
  // SseEventFrame.payload 为联合类型 SseEventPayload，strict 模式下显式收窄为具体 Payload
  const payload = frame.payload as ContentDeltaPayload;
  const cleanedChart = stripDanglingChartPlaceholders(payload.delta, ["sales_q4"]);
  const cleaned = stripDanglingArtifactPlaceholders(cleanedChart, [{ type: "report", id: "r1" }]);
  console.log(cleaned);
}

const phase: TurnPhase = "reconcile";
const msg: CanonicalMessage = {
  role: "assistant",
  blocks: [{ type: "text", text: `Current phase: ${phase}` }]
};
```

## 核心导出概览

- **SSE v1 帧**：`ALLOWED_EVENTS`、`formatSseFrame`、`parseSseFrame`、`ProtocolValidationError`、全部 18 类 `*Payload` 接口
- **状态机与快照**：`TurnPhase`、`TransitionRecord`、`TurnSnapshot`、`TurnSnapshotStatus`、`SnapshotStepRecord`、`CustomArtifactRecord`
- **任务与占位符**：`normalizeTaskStatus`、`mergeTaskRecord`、`ArtifactPlaceholder`、`extractChartPlaceholders`、`stripDanglingChartPlaceholders`、`extractArtifactPlaceholders`、`stripDanglingArtifactPlaceholders`
- **审计与消息**：`CanonicalMessage`、`TurnAuditRecord`、`ToolAuditRecord`

## 本地验证

```bash
pnpm install --frozen-lockfile
pnpm run verify
```

## 开源协议

[Apache-2.0](LICENSE)