# agent-protocol

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

`TidaltoLabs/agent-kit` 的 **L0 同源通信契约仓**，同时维护 Python（`tidaltolabs-agent-protocol==1.0.0b8`）与 TypeScript（`@tidaltolabs/agent-protocol@1.0.0-beta.8`）双端实现，通过黄金夹具锁死线缆格式与类型语义，作为服务端内核、运行时、插件体系与前端无头 SDK 之间的**唯一协议真相源**。

## 核心职责

- **SSE v1 强类型流式协议（19 类事件）**：定义 `run_started` 至 `done`/`error` 及第 19 类水平触发阶段事件 `phase_changed` 的双端同构帧格式（`id: <seq>\nevent: <type>\ndata: <camelCase JSON>\n\n`），严格校验 `seq >= 1` 单调性及线缆 `camelCase` 字段约定。
- **12 态强约束回合状态机**：通过 `TURN_PHASES` 与 `ALLOWED_TRANSITIONS` 定义从 `ingress` 到 4 个终态（`done` / `parked_hitl` / `cancelled` / `failed`）的合法转移邻接表；禁止跳过阶段与终态逆转。
- **同构回合归约器与快照**：Python 端 `TurnFrameAccumulator`（`apply` -> `to_snapshot`）与 TypeScript 端（配合 `@tidaltolabs/agent-state` 的 `reduceTurnFrame`）消费同一套 `SseEventFrame` 流，产出完全对齐的 `TurnSnapshot`。
- **Canonical 多模态消息模型**：统一 `system` / `user` / `assistant` / `tool` 角色及 6 类 `ContentBlock`（`text`、`thinking`、`tool_call`、`tool_result`、`image`、`artifact_ref`）。
- **人机协同（HITL）、异步任务与双审计契约**：统一 `HitlRequestPayload` / `HitlResolution`（4 种形态、动态表单与 `confirm`/`revise`/`cancel` 动作）、`AsyncTaskRecord` 状态归并及 `TurnAuditRecord` / `ToolAuditRecord` 审计落库结构。
- **内联占位符解析与悬空清理**：处理正文内的 `[[chart:<id>]]` 与 `[[artifact:<type>:<id>]]` 锚点，清理缺失对应载荷事件的悬空占位符。

## 12 态回合状态机总览

```mermaid
stateDiagram-v2
    [*] --> ingress: "进入回合"
    ingress --> route: "进入意图与模式路由"
    ingress --> finalize: "前置拦截/快速终结"
    ingress --> failed
    ingress --> cancelled

    route --> reconcile: "进入状态调谐闭环"
    route --> parked_hitl: "前置人机协同挂起"
    route --> finalize: "快速拒答/直出"
    route --> failed
    route --> cancelled

    reconcile --> call_llm: "调谐完成，调用模型"
    reconcile --> synthesis: "跳过工具直达综合收尾"
    reconcile --> finalize: "预算或策略直接收口"
    reconcile --> failed
    reconcile --> cancelled

    call_llm --> act_tools: "模型输出工具调用"
    call_llm --> exit_gate: "无工具调用，进入退出门禁"
    call_llm --> finalize
    call_llm --> failed
    call_llm --> cancelled

    act_tools --> reconcile: "工具执行完毕，继续下一轮调谐"
    act_tools --> parked_hitl: "工具触发 HITL 暂停"
    act_tools --> synthesis: "触发综合收尾"
    act_tools --> finalize
    act_tools --> failed
    act_tools --> cancelled

    exit_gate --> reconcile: "门禁判定需补充调谐"
    exit_gate --> synthesis: "通过门禁，进入综合收尾"
    exit_gate --> finalize
    exit_gate --> failed
    exit_gate --> cancelled

    synthesis --> finalize: "收尾内容完成"
    synthesis --> failed
    synthesis --> cancelled

    finalize --> done: "正常结束"
    finalize --> parked_hitl: "等待人工恢复"
    finalize --> failed
    finalize --> cancelled

    done --> [*]
    parked_hitl --> [*]
    failed --> [*]
    cancelled --> [*]
```

## 双端包信息与安装

| 生态 | 包名 | 当前版本 | 包路径 | 安装方式 |
|---|---|---|---|---|
| **Python** | `tidaltolabs-agent-protocol` | `1.0.0b8` | [python/](python/README.md) | `uv add --prerelease=allow "tidaltolabs-agent-protocol==1.0.0b8"` 或 `pip install --pre "tidaltolabs-agent-protocol==1.0.0b8"` |
| **TypeScript / JS** | `@tidaltolabs/agent-protocol` | `1.0.0-beta.8` | [ts/](ts/README.md) | `pnpm add @tidaltolabs/agent-protocol@1.0.0-beta.8` |

## 仓库目录结构

```text
agent-protocol/
├── python/                     # Python 契约包（PEP 420: tidaltolabs.agent_protocol）
│   ├── README.md               # Python 包使用说明与快速上手
│   ├── src/tidaltolabs/agent_protocol/
│   └── tests/
├── ts/                         # TypeScript 契约包（@tidaltolabs/agent-protocol，零运行时依赖）
│   ├── README.md               # TypeScript 包使用说明与快速上手
│   ├── src/
│   └── tests/
├── fixtures/                   # Py/TS 双端共测黄金契约夹具（SSE 帧、状态跃迁、快照等价性）
└── docs/                       # 详尽参考文档
    ├── guide.md                # 核心概念、线缆格式、HITL 与占位符使用指南
    ├── api-reference.md        # 19 类事件负载、状态机、消息与审计全量 API 字段手册
    └── integration.md          # 与 agent-core / agent-runtime / agent-web-core / agent-plugins 对接契约
```

## 文档导航

| 文档 | 内容摘要 | 适用读者 |
|---|---|---|
| [Python 子包说明](python/README.md) | PyPI 安装、Pydantic v2 用法、`TurnFrameAccumulator` 示例与本地测试 | Python 服务端 / 内核 / 插件开发者 |
| [TypeScript 子包说明](ts/README.md) | npm 安装、`parseSseFrame`/`formatSseFrame` 与类型收窄示例 | 前端与 Node 网关开发者 |
| [使用指南](docs/guide.md) | 12 态跃迁守则、SSE 线缆格式、HITL 交互与 `[[chart:]]`/`[[artifact:]]` 清理 | 所有消费本契约的开发者 |
| [完整 API 与字段参考](docs/api-reference.md) | 全部 82 个 Python 导出符号与 TS 对应接口的参数、类型、约束与默认值 | 需要精确字段契约的研发 |
| [跨仓对接契约](docs/integration.md) | 在 `agent-core`/`agent-runtime`/`agent-web-core`/`agent-plugins` 中的协同链路与破坏性变更迁移说明 | 全栈接入与架构维护者 |

## 本地双端校验

```bash
# Python 端静态检查与单测
cd python && uv run --extra dev ruff check . && uv run --extra dev mypy src tests && uv run --extra dev pytest --cov=tidaltolabs.agent_protocol --cov-fail-under=85 -q

# TypeScript 端类型检查、构建与测试
cd ts && pnpm install --frozen-lockfile && pnpm run verify
```

## 开源协议

[Apache-2.0](LICENSE)
