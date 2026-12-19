"""单一事实源 JSON Schema 与 Python Pydantic 模型反射一致性测试。"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from pydantic_core import PydanticUndefined

import tidaltolabs.agent_protocol as proto
from tidaltolabs.agent_protocol._schema import load_protocol_schema
from tidaltolabs.agent_protocol.events import _PAYLOAD_MODELS
from tidaltolabs.agent_protocol.tasks import ArtifactRef, HitlFormField, HitlOption


def _assert_model_matches_schema(model_cls: type[Any], obj_schema: dict[str, Any], label: str) -> None:
    """反射核对 Pydantic 模型字段、required、默认值与 Schema 完全对等。"""
    props: dict[str, Any] = obj_schema["properties"]
    required_set = set(obj_schema.get("required", []))
    model_aliases: dict[str, Any] = {}
    model_required: set[str] = set()

    for fname, finfo in model_cls.model_fields.items():
        alias = finfo.alias or fname
        model_aliases[alias] = finfo
        if finfo.is_required():
            model_required.add(alias)

    assert set(model_aliases.keys()) == set(props.keys()), (
        f"{label} 字段集合漂移: model={sorted(model_aliases.keys())} schema={sorted(props.keys())}"
    )
    assert model_required == required_set, (
        f"{label} required 集合漂移: model={sorted(model_required)} schema={sorted(required_set)}"
    )

    for alias, finfo in model_aliases.items():
        prop_schema = props[alias]
        if alias in required_set:
            continue
        assert "default" in prop_schema, f"{label}.{alias} 为可选字段但 Schema 缺少 default"
        schema_default = prop_schema["default"]
        if finfo.default is not PydanticUndefined:
            assert finfo.default == schema_default, (
                f"{label}.{alias} 默认值漂移: model={finfo.default!r} schema={schema_default!r}"
            )
        elif finfo.default_factory is not None:
            model_default = finfo.default_factory()
            assert model_default == schema_default, (
                f"{label}.{alias} 工厂默认值漂移: model={model_default!r} schema={schema_default!r}"
            )
        else:
            raise AssertionError(f"{label}.{alias} 既非必填也无默认值")


def test_schema_models_and_constants_parity() -> None:
    """核验 19 类事件模型、3 个子模型、8 组常量及 PEP 420 / 公开导出规范。"""
    schema = load_protocol_schema()
    defs = schema["$defs"]

    # 1. 核验 8 组核心常量
    assert set(proto.ALLOWED_EVENTS) == set(defs["SseEventType"]["enum"])
    assert list(proto.TURN_PHASES) == defs["TurnPhase"]["enum"]
    assert set(proto.TERMINAL_TURN_PHASES) == set(defs["TerminalTurnPhase"]["enum"])
    assert {k: sorted(v) for k, v in proto.ALLOWED_TRANSITIONS.items()} == {
        k: sorted(v) for k, v in schema["x-allowedTransitions"].items()
    }
    assert list(proto.FINISH_REASONS) == defs["FinishReason"]["enum"]
    assert list(proto.TASK_STATUSES) == defs["TaskStatus"]["enum"]
    assert set(proto.TERMINAL_TASK_STATUSES) == set(defs["TerminalTaskStatus"]["enum"])
    assert list(proto.GUARD_SOURCES) == defs["GuardSource"]["enum"]

    # 2. 核验 19 类事件模型
    event_schemas = defs["events"]
    assert set(_PAYLOAD_MODELS.keys()) == set(event_schemas.keys())
    for event_name, model_cls in _PAYLOAD_MODELS.items():
        _assert_model_matches_schema(model_cls, event_schemas[event_name], f"events.{event_name}")

    # 3. 核验 3 个嵌套协议子模型
    sub_models: tuple[tuple[str, type[Any]], ...] = (
        ("HitlOption", HitlOption),
        ("HitlFormField", HitlFormField),
        ("ArtifactRef", ArtifactRef),
    )
    for name, sub_model_cls in sub_models:
        _assert_model_matches_schema(sub_model_cls, defs[name], f"$defs.{name}")
        assert defs[name]["x-extraPolicy"] == "ignore"

    # 4. 核验 BI 私有硬字段已彻底移除
    assert "scopeCode" not in event_schemas["evidence_table"]["properties"]
    assert "scopeName" not in event_schemas["evidence_table"]["properties"]
    assert "exportTicket" not in event_schemas["evidence_table"]["properties"]
    assert "sqlTrace" not in event_schemas["evidence_meta"]["properties"]
    assert "sql_trace" not in proto.TurnSnapshot.model_fields

    # 5. 核验 PEP 420 原生命名空间包（src/tidaltolabs 下严禁 __init__.py）及无私有导出
    ns_init = Path(__file__).resolve().parents[1] / "src/tidaltolabs/__init__.py"
    assert not ns_init.exists()
    assert all(not name.startswith("_") or name == "__version__" for name in proto.__all__)
