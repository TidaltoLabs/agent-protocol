"""随包分发的跨语言 Golden Fixtures 读取模块（供 Python / TypeScript / `agent-eval` 共享）。"""

from __future__ import annotations

import copy
import json
import re
from functools import lru_cache
from importlib.resources import files
from typing import Any

# 仅允许安全的文件基名，阻断路径穿越与绝对路径注入
_SAFE_FIXTURE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


def _normalize_fixture_filename(name: str) -> str:
    """规范化 Golden Fixture 文件名并拒绝非法路径字符。

    参数:
        name: 夹具逻辑名（如 `"sse-events"`）或带 `.json` 后缀的文件名（如 `"sse-events.json"`）。

    返回:
        规范化后的 `.json` 文件基名。

    异常:
        ValueError: 名称为空、包含路径分隔符、`..` 或非法字符时抛出。
    """
    if not isinstance(name, str) or not name:
        raise ValueError(f"Golden fixture 名称必须为非空字符串，收到: {name!r}")
    candidate = name if name.endswith(".json") else f"{name}.json"
    if ".." in candidate or "/" in candidate or "\\" in candidate or _SAFE_FIXTURE_NAME_RE.fullmatch(candidate) is None:
        raise ValueError(f"非法的 Golden fixture 名称: {name!r}")
    return candidate


@lru_cache(maxsize=8)
def _read_fixture_cached(filename: str) -> dict[str, Any]:
    """从包内 `_fixtures/` 读取并缓存指定 Golden Fixture JSON 对象。"""
    resource = files(__package__).joinpath("_fixtures").joinpath(filename)
    if not resource.is_file():
        raise FileNotFoundError(f"未找到随包 Golden fixture: _fixtures/{filename}")
    data = json.loads(resource.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Golden fixture 顶层必须为 JSON 对象: {filename}")
    return data


def load_golden_fixtures(name: str) -> dict[str, Any]:
    """加载随包分发的跨语言 Golden Fixture 字典（返回深拷贝以避免污染进程缓存）。

    参数:
        name: 夹具逻辑名或文件名（如 `"sse-events"`、`"canonical-messages.json"`、`"turn-snapshots"`）。

    返回:
        解析后的 JSON 顶层字典深拷贝。

    异常:
        ValueError: 名称非法或 JSON 顶层不是对象时抛出。
        FileNotFoundError: 指定的随包夹具不存在时抛出。
    """
    filename = _normalize_fixture_filename(name)
    return copy.deepcopy(_read_fixture_cached(filename))


def load_sse_golden_cases() -> list[dict[str, Any]]:
    """加载随包分发的 SSE v1 黄金契约用例列表（`sse-events.json` 的 `cases` 字段）。

    返回:
        用例字典列表的深拷贝。

    异常:
        ValueError: `cases` 字段缺失或不是列表时抛出。
    """
    payload = load_golden_fixtures("sse-events")
    cases = payload.get("cases")
    if not isinstance(cases, list):
        raise ValueError("sse-events.json 缺少合法的 cases 列表")
    return cases
