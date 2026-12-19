"""跨语言单一事实源协议 Schema 读取模块。"""

from __future__ import annotations

import json
from functools import lru_cache
from importlib.resources import files
from typing import Any


@lru_cache(maxsize=1)
def load_protocol_schema() -> dict[str, Any]:
    """加载随包分发的 `_schema.json` 单一事实源字典（带进程级缓存）。

    返回:
        解析后的 JSON Schema Draft 2020-12 字典对象。
    """
    schema_text = files(__package__).joinpath("_schema.json").read_text(encoding="utf-8")
    data = json.loads(schema_text)
    if not isinstance(data, dict):
        raise ValueError("内置 _schema.json 顶层必须为 JSON 对象")
    return data
