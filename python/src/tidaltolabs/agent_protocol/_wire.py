"""SSE v1 线缆 JSON 校验、ISO 日期时间格式化与键名规范辅助函数。"""

from __future__ import annotations

import json
import math
from collections.abc import Mapping
from datetime import datetime
from typing import Any, NoReturn

from pydantic import BaseModel

from tidaltolabs.agent_protocol.errors import ProtocolValidationError
from tidaltolabs.agent_protocol.tasks import ArtifactRef, HitlFormField, HitlOption

# DoneUsage 严格 camelCase 键名映射（与 Schema $defs.DoneUsage 对齐）
_DONE_USAGE_INT_KEYS: tuple[str, ...] = (
    "promptTokens",
    "completionTokens",
    "totalTokens",
    "cachedTokens",
    "reasoningTokens",
)
_DONE_USAGE_SNAKE_TO_CAMEL: dict[str, str] = {
    "prompt_tokens": "promptTokens",
    "completion_tokens": "completionTokens",
    "total_tokens": "totalTokens",
    "cached_tokens": "cachedTokens",
    "reasoning_tokens": "reasoningTokens",
    "cache_hit_pct": "cacheHitPct",
}


def _reject_json_constant(constant: str) -> NoReturn:
    """拒绝 JSON 中的非标准数值常量（NaN / Infinity / -Infinity）。"""
    raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 负载禁止非有限数值常量: {constant}")


def _format_iso_datetime(value: datetime) -> str:
    """将 Python datetime 格式化为与 TypeScript 字节级等价的 ISO-8601 字符串。

    微秒部分去除尾随零；零时区偏移（`+00:00` / `-00:00`）统一输出为 `Z`。
    """
    iso = value.isoformat()
    if value.microsecond:
        head, tail = iso.split(".", 1)
        frac_end = 0
        while frac_end < len(tail) and tail[frac_end].isdigit():
            frac_end += 1
        frac = tail[:frac_end].rstrip("0")
        rest = tail[frac_end:]
        iso = f"{head}.{frac}{rest}" if frac else f"{head}{rest}"
    if iso.endswith("+00:00") or iso.endswith("-00:00"):
        iso = f"{iso[:-6]}Z"
    return iso


def _json_default(value: Any) -> Any:
    """线缆 JSON 序列化默认转换器：`datetime` 规范为 RFC 3339 / `Z`，其余回退 `str`。"""
    if isinstance(value, datetime):
        return _format_iso_datetime(value)
    return str(value)


def _assert_json_finite(value: Any, path: str = "$", _seen: set[int] | None = None) -> None:
    """递归校验 JSON 载荷不含 `NaN`、`Infinity`、`-Infinity` 与循环引用。

    参数:
        value: 待校验的任意 Python 对象。
        path: 当前 JSONPath，用于生成清晰报错信息。
        _seen: 当前递归栈中活跃容器的 `id()` 集合（回溯时移除，允许无环共享引用）。

    异常:
        ProtocolValidationError: 检测到非有限浮点或循环引用时抛出 `INVALID_JSON_PAYLOAD`。
    """
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"{path} 包含非有限浮点数: {value!r}")
        return
    if not isinstance(value, (Mapping, list, tuple)):
        return
    seen = _seen if _seen is not None else set()
    obj_id = id(value)
    if obj_id in seen:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"{path} 存在循环引用")
    seen.add(obj_id)
    try:
        if isinstance(value, Mapping):
            for key, item in value.items():
                if isinstance(key, float) and not math.isfinite(key):
                    raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"{path} 字典键包含非有限浮点数: {key!r}")
                _assert_json_finite(item, f"{path}.{key}", seen)
        else:
            for idx, item in enumerate(value):
                _assert_json_finite(item, f"{path}[{idx}]", seen)
    finally:
        seen.remove(obj_id)


def _dumps_wire_json(data: Mapping[str, Any]) -> str:
    """以严格有限数值与统一时间格式将载荷字典序列化为线缆 JSON 字符串。"""
    _assert_json_finite(data)
    try:
        return json.dumps(data, ensure_ascii=False, allow_nan=False, default=_json_default)
    except (ValueError, TypeError, RecursionError) as exc:
        raise ProtocolValidationError("INVALID_JSON_PAYLOAD", f"SSE 载荷 JSON 序列化失败: {exc}") from exc


def _reject_wire_snake_case(data: Mapping[str, Any], model_cls: type[BaseModel], context: str) -> None:
    """校验 SSE 线缆 JSON 仅使用 camelCase 字段名，禁止出现 snake_case 别名。"""
    for fname, finfo in model_cls.model_fields.items():
        alias = finfo.alias
        if alias and alias != fname and fname in data:
            raise ProtocolValidationError(
                "INVALID_JSON_PAYLOAD",
                f"{context} 线缆负载禁止使用 snake_case 字段: {fname}（应使用 {alias}）",
            )


def _find_done_usage_snake_key(usage: Mapping[str, Any]) -> tuple[str, str] | None:
    """检查 `done.usage` 是否含非法 `snake_case` 键，命中则返回 `(snake_key, camel_key)`。"""
    for snake_key, camel_key in _DONE_USAGE_SNAKE_TO_CAMEL.items():
        if snake_key in usage:
            return snake_key, camel_key
    return None


def _validate_done_usage_wire(usage: Any) -> dict[str, Any]:
    """校验 `done.usage` 符合单一事实源 `$defs.DoneUsage` 约束（严格 camelCase 与非负数值）。

    异常:
        ValueError: 字段类型非法、为负数、非有限数或使用 `snake_case` 键名时抛出。
    """
    if not isinstance(usage, Mapping):
        raise ValueError("done.usage 必须为 JSON 对象")
    bad_pair = _find_done_usage_snake_key(usage)
    if bad_pair is not None:
        snake_key, camel_key = bad_pair
        raise ValueError(f"done.usage 线缆负载禁止使用 snake_case 字段: {snake_key}（应使用 {camel_key}）")
    out: dict[str, Any] = {}
    for key, val in usage.items():
        if key in _DONE_USAGE_INT_KEYS:
            if val is None:
                raise ValueError(f"done.usage.{key} 不允许为 null")
            if isinstance(val, bool) or not isinstance(val, int) or val < 0:
                raise ValueError(f"done.usage.{key} 必须为非负整数，收到: {val!r}")
            out[key] = val
        elif key == "cacheHitPct":
            if val is None:
                # 与 TS 可空字段省略语义对齐，避免序列化保留 null
                continue
            if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val) or val < 0:
                raise ValueError(f"done.usage.cacheHitPct 必须为非负有限数值或 null，收到: {val!r}")
            out[key] = val
        elif val is not None:
            out[key] = val
    return out


def _validate_wire_nested_camel(event_name: str, parsed: Mapping[str, Any]) -> None:
    """递归校验常见嵌套协议子模型严格使用 camelCase 键名。"""
    if event_name == "hitl_request":
        options = parsed.get("options")
        if isinstance(options, list):
            for idx, opt in enumerate(options):
                if isinstance(opt, Mapping):
                    _reject_wire_snake_case(opt, HitlOption, f"hitl_request.options[{idx}]")
        fields = parsed.get("fields")
        if isinstance(fields, list):
            for idx, fld in enumerate(fields):
                if isinstance(fld, Mapping):
                    _reject_wire_snake_case(fld, HitlFormField, f"hitl_request.fields[{idx}]")
                    sub_opts = fld.get("options")
                    if isinstance(sub_opts, list):
                        for oidx, opt in enumerate(sub_opts):
                            if isinstance(opt, Mapping):
                                _reject_wire_snake_case(
                                    opt, HitlOption, f"hitl_request.fields[{idx}].options[{oidx}]"
                                )
    elif event_name == "async_task_updated":
        artifact = parsed.get("artifact")
        if isinstance(artifact, Mapping):
            _reject_wire_snake_case(artifact, ArtifactRef, "async_task_updated.artifact")
    elif event_name == "done":
        usage = parsed.get("usage")
        if isinstance(usage, Mapping):
            bad_pair = _find_done_usage_snake_key(usage)
            if bad_pair is not None:
                snake_key, camel_key = bad_pair
                raise ProtocolValidationError(
                    "INVALID_JSON_PAYLOAD",
                    f"done.usage 线缆负载禁止使用 snake_case 字段: {snake_key}（应使用 {camel_key}）",
                )
