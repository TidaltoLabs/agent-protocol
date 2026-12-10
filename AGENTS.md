# AGENTS.md

本文件规定 `TidaltoLabs/agent-protocol`（L0 双端同源协议仓）的开发与校验约定。

- 所有代码注释、文档、提交说明统一使用 **简体中文**。
- Python 端位于 `python/`，采用 PEP 420 原生命名空间包（`python/src/tidaltolabs/` 下严禁放置 `__init__.py`）。
- TypeScript 端位于 `ts/`，保持运行时零第三方依赖。
- 增删 SSE v1 事件类型、字段名或错误码时，必须同步修改 Python 端、TS 端与总仓 `fixtures/protocol-v1/sse-events.json`。
