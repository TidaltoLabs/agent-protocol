# @tidaltolabs/agent-protocol

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

`TidaltoLabs/agent-kit` 的 TypeScript / Node 端同源通信契约包，零第三方运行时依赖，提供强类型 SSE v1 事件帧解析/序列化、Canonical 消息模型、Task/HITL/遥测类型声明与 `[[chart:id]]` 占位符处理工具。

## 安装

```bash
pnpm add @tidaltolabs/agent-protocol
# 或 npm install @tidaltolabs/agent-protocol
```

## 快速上手

```ts
import {
  formatSseFrame,
  parseSseFrame,
  stripDanglingChartPlaceholders,
  type CanonicalMessage
} from "@tidaltolabs/agent-protocol";

const raw = formatSseFrame("content_delta", {
  seq: 1,
  delta: "已完成指标归因：\n[[chart:sales_q4]]\n[[chart:ghost]]"
});

const frame = parseSseFrame(raw);
if (frame.event === "content_delta") {
  const cleaned = stripDanglingChartPlaceholders(frame.payload.delta, ["sales_q4"]);
  console.log(cleaned);
}

const msg: CanonicalMessage = {
  role: "assistant",
  blocks: [{ type: "text", text: "Hello Agent Kit" }]
};
```

## 本地验证

```bash
pnpm install --frozen-lockfile
pnpm run verify
```

## 开源协议

[Apache-2.0](LICENSE)
