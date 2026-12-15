# agent-protocol 使用指南

本指南介绍 `agent-protocol` 在水平触发（Level-Triggered）智能体体系中的设计原则、线缆约定及核心能力用法。

---

## 1. 线缆命名约定与别名模型（Wire vs Internal）

`agent-protocol` 通过两条铁律保障 Python 后端与 TypeScript 前端的跨语言同构性：

1. **SSE 线上线缆一律使用 `camelCase`**：
   - Python 端 `ProtocolModel` 继承了全局别名生成器（`to_camel`），开启 `populate_by_name=True` 与 `validate_by_alias=True`。
   - 调用 `model_dump(by_alias=True, exclude_none=True)` 或 `format_sse_frame` / `build_sse_frame` 时，输出自动转换为 `camelCase`（例如 `step_id -> stepId`、`subagent_steps -> subagentSteps`）。
   - 解析线缆输入时（`parse_sse_frame`），**严格拒绝线缆中的 `snake_case` 混入**（如直接出现 `step_id` 而非 `stepId`），并拒绝同字段的 `snake_case` 与 `camelCase` 别名同时冲突传入，防止协议静默漂移。
2. **自定义业务自由字典原样透传**：
   - `evidence_table.rows`、`chart.option`、`custom_artifact.data`、`args_summary`、`result_summary`、`metadata`、`initial_values`、`payload` 等自由业务字典中的键名与 `null` 值**不做强制 CamelCase 转换，也不做递归裁剪**。

---

## 2. 12 态水平触发状态机用法

### 2.1 状态集合

- **12 个标准阶段（`TURN_PHASES`）**：
  - 入口与路由：`ingress` -> `route`
  - 水平触发执行环：`reconcile` -> `call_llm` -> `act_tools` -> `exit_gate`
  - 综合收尾：`synthesis` -> `finalize`
  - 4 个终态（`TERMINAL_TURN_PHASES`）：`done`、`parked_hitl`、`cancelled`、`failed`
- **不变量**：
  - 所有非终态均可直接跃迁至 `finalize`、`failed`、`cancelled`（其中 `synthesis` 仅可至 `finalize` / `failed` / `cancelled`）。
  - 所有终态在 `ALLOWED_TRANSITIONS` 中的后继集合均为空（不可再向外跃迁）。

### 2.2 校验跃迁

```python
from tidaltolabs.agent_protocol import (
    InvalidTransitionError,
    is_allowed_transition,
    validate_transition,
)

if is_allowed_transition("reconcile", "call_llm"):
    validate_transition("reconcile", "call_llm")

try:
    validate_transition("done", "reconcile")
except InvalidTransitionError as exc:
    print(exc.error_code, exc.from_phase, exc.to_phase)
    # 输出: INVALID_TRANSITION done reconcile
```

TypeScript 端提供完全一致的 `isTurnPhase`、`isAllowedTransition`、`validateTransition` 与 `InvalidTransitionError`。

---

## 3. SSE v1 事件帧构建、解析与序号语义

### 3.1 标准线缆格式

每一条 SSE v1 事件帧由 `id`、`event`、`data` 三行及末尾空行 `\n\n` 组成：

```text
id: 1
event: run_started
data: {"seq":1,"runId":"run_001","conversationUid":"conv_001","mode":"default"}

```

- `seq` 必须为**正整数（`>= 1`，拒绝 `bool` 与 `<= 0`）**，用于浏览器 `EventSource` / Fetch 断点续传的 `afterSeq` / `Last-Event-ID` 去重与乱序丢弃。
- `build_sse_frame(seq, event_name, payload)` 返回强类型 `SseEventFrame`，可直接传给 `TurnFrameAccumulator.apply(frame)` 或调用 `frame.to_sse()` 输出文本，避免先序列化再反序列化。

---

## 4. 回合快照归约器（`TurnFrameAccumulator`）

`TurnFrameAccumulator` 用于在服务端（如 `agent-runtime` 回合结束落库持久化、历史回放对账）将整条 SSE 帧流归约为不可变的 `TurnSnapshot`：

```python
from tidaltolabs.agent_protocol import TurnFrameAccumulator, build_sse_frame

acc = TurnFrameAccumulator(
    run_id="run_123",
    conversation_uid="conv_456",
    mode="analysis",
    enforce_monotonic_seq=True,  # 默认开启：忽略或校验非单调重复 seq
)

acc.apply(build_sse_frame(1, "run_started", {"runId": "run_123", "conversationUid": "conv_456", "mode": "analysis"}))
acc.apply(build_sse_frame(2, "step_start", {"stepId": "s1", "toolName": "sql_query", "title": "执行指标查询", "stepIndex": 1, "phase": "act_tools", "category": "query"}))
acc.apply(build_sse_frame(3, "step_end", {"stepId": "s1", "status": "ok", "latencyMs": 142, "ok": True, "resultSummary": {"rows": 25}}))
acc.apply(build_sse_frame(4, "content_delta", {"delta": "查询完毕，共 25 条记录。"}))
acc.apply(build_sse_frame(5, "done", {"finishReason": "stop", "usage": {"promptTokens": 500, "completionTokens": 40, "totalTokens": 540}}))

snapshot = acc.to_snapshot()
assert snapshot.status == "completed"
assert len(snapshot.steps) == 1
```

**核心归约行为细节**：
- 当收到 `content_reset` 事件时，累加器自动清空已累计的正文切片（用于错误恢复或兜底重写）。
- 当收到 `done` 或 `error` 终态帧时，累加器自动将仍停留在 `running` 状态的主步骤与子代理步骤收敛（分别置为 `"warn"` 或 `"error"`），与前端 `@tidaltolabs/agent-state` 保持逐帧一致。
- `custom_artifact` 事件支持 `mode="replace" | "merge" | "append"` 三种增量归并策略（字符串拼接、列表追加、键覆盖）。

---

## 5. HITL 人机协同模型与 4 种交互形态

`HitlRequestPayload`（及 SSE 事件 `HitlRequestEventPayload`）支持 4 种 `kind`：

| `kind` | 典型场景 | 核心依赖字段 |
|---|---|---|
| `"clarification"` | 意图/口径追问澄清 | `prompt` + 可选 `options` + `allow_custom_input` |
| `"disambiguation"` | 实体/指标同名消歧 | `entity_type` + `options`（支持 `multi_select`） |
| `"approval"` | 高风险操作/外发/写库审批 | `prompt` + 确认/取消或表单字段 |
| `"form"` | 报告大纲修订、参数补齐 | `fields`（7 种 `HitlFieldType`：`text`/`textarea`/`number`/`select`/`multiselect`/`boolean`/`date`）+ `initial_values` |

用户提交决策时构造 `HitlResolution`：
- `action`: `"confirm"` | `"revise"` | `"cancel"`（支持 `agent-plugins` 中的多轮 0-LLM 局部修订）。
- 表单提交值置于 `payload` 字典中；自定义自由输入文本置于 `custom_input`；单选/多选置于 `selected_option_id` / `selected_option_ids`。

---

## 6. 正文内联占位符与悬空清理

模型正文可以通过统一占位符锚定可视化组件，避免正文内嵌冗长 JSON：
- **图表锚点**：`[[chart:<chart_id>]]`，仅允许 `[A-Za-z0-9_-]+`。
- **自定义交付物锚点**：`[[artifact:<artifact_type>:<artifact_id>]]` 或附带可选标签后缀 `[[artifact:<type>:<id>|label]]`（`artifact_type` 支持 `[A-Za-z0-9_-]+`，`artifact_id` 支持 `[A-Za-z0-9_.-]+`）。

当工具执行失败或被拦截未发射对应 `chart` / `custom_artifact` 事件时，必须在持久化或渲染前清理悬空占位符：

```python
from tidaltolabs.agent_protocol import (
    strip_dangling_artifact_placeholders,
    strip_dangling_chart_placeholders,
)

text = "收入趋势如下：\n[[chart:c1]]\n\n\n[[chart:ghost]]\n\n报告见：[[artifact:report:rep_1|可行性报告]]"
text = strip_dangling_chart_placeholders(text, valid_chart_ids=["c1"])
text = strip_dangling_artifact_placeholders(text, valid_artifacts=["report:rep_1"])
# valid_artifacts 同时匹配 "<artifact_type>:<artifact_id>" 或纯 "<artifact_id>"
```

清理函数会自动将因删除占位符产生的 3 个以上连续换行折叠为双换行 `\n\n` 并做 `.strip()`。

---

## 7. `PersistedProtocolModel` 与落库宽容性

- **传输模型（`ProtocolModel`）**：配置 `extra="forbid"`，严格拒绝未知字段，防止协议接口静默传参错误。
- **持久化历史读取模型（`PersistedProtocolModel`）**：配置 `extra="ignore"`，应用于 `TurnSnapshot`、`SnapshotStepRecord`、`AsyncTaskRecord`、`ArtifactRef`、`CustomArtifactRecord`、`TransitionRecord`、`TurnAuditRecord`、`ToolAuditRecord` 等可能从历史数据库 JSONB 反序列化的对象，确保系统升级新增或下线字段后仍能平滑读取历史对话快照。
