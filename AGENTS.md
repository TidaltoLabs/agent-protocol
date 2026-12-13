# AGENTS.md

本文件规定 `TidaltoLabs/agent-protocol`（L0 双端同源协议仓）的开发与校验约定。

- 所有代码注释、文档、提交说明统一使用 **简体中文**。
- Python 端位于 `python/`，采用 PEP 420 原生命名空间包（`python/src/tidaltolabs/` 下严禁放置 `__init__.py`）。
- TypeScript 端位于 `ts/`，保持运行时零第三方依赖。
- **双端同源对称约束**：增删 SSE v1 事件类型、字段名、错误码，或变更 `TurnPhase`/`TransitionRecord`/`TurnSnapshot`/`CanonicalMessage`/`TurnAuditRecord`/`ToolAuditRecord` 契约时，必须同步修改 Python 端、TS 端与总仓 `fixtures/protocol-v1/sse-events.json`。
- **预发布版本号映射规则**：打 `vX.Y.Z-beta.N` 标签时，Python `pyproject.toml` 与 `__version__` 必须同步为 PEP 440 格式 `X.Y.ZbN`（如 `1.0.0b1`），TS `package.json` 必须为标准 SemVer `X.Y.Z-beta.N`（并由发布流程推送至 npm `beta` dist-tag）。