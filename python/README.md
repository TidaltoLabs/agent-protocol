# tidaltolabs-agent-protocol

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

`TidaltoLabs/agent-kit` 的 Python 端同源通信契约包（PEP 420 原生命名空间包 `tidaltolabs.agent_protocol`），基于 Pydantic v2 提供 CamelCase/SnakeCase 自动映射与严格 SSE v1 事件帧校验。

## 安装

```bash
pip install tidaltolabs-agent-protocol
# 或使用 uv
uv add tidaltolabs-agent-protocol
```

## 快速上手

```python
from tidaltolabs.agent_protocol import (
    CanonicalMessage,
    TextBlock,
    format_sse_frame,
    parse_sse_frame,
    strip_dangling_chart_placeholders,
)

# 1. 构造并格式化标准 SSE v1 事件帧（自动输出 id 与 camelCase JSON）
raw = format_sse_frame(
    "content_delta",
    {"seq": 1, "delta": "分析完成，见图表：[[chart:rev_q4]]\n[[chart:missing]]"},
)

# 2. 解析并强类型校验 SSE 帧
frame = parse_sse_frame(raw)
print(frame.event, frame.seq, frame.payload.delta)

# 3. 清理正文中悬空的图表占位符
cleaned = strip_dangling_chart_placeholders(frame.payload.delta, valid_chart_ids={"rev_q4"})

# 4. 构造统一 Canonical 消息
msg = CanonicalMessage(role="assistant", blocks=[TextBlock(text=cleaned)])
print(msg.model_dump_json(by_alias=True))
```

## 本地验证

```bash
uv run --extra dev ruff check .
uv run --extra dev mypy src tests
uv run --extra dev pytest --cov=tidaltolabs.agent_protocol --cov-fail-under=85 -q
```

## 开源协议

[Apache-2.0](LICENSE)
