"""正文图表占位符 `[[chart:<id>]]` 解析与悬空清理工具。"""

from __future__ import annotations

import re
from collections.abc import Iterable

_CHART_PLACEHOLDER_RE = re.compile(r"\[\[chart:([A-Za-z0-9_-]+)\]\]")


def extract_chart_placeholders(text: str) -> list[str]:
    """按出现顺序提取正文中的 `[[chart:<id>]]` 图表标识列表。"""
    if not text:
        return []
    return _CHART_PLACEHOLDER_RE.findall(text)


def strip_dangling_chart_placeholders(text: str, valid_chart_ids: Iterable[str]) -> str:
    """移除正文中没有对应已发射图表载荷的悬空 `[[chart:<id>]]` 占位符，并整理多余空行。"""
    if not text:
        return ""
    valid_set = set(valid_chart_ids)

    def _replace(match: re.Match[str]) -> str:
        chart_id = match.group(1)
        return match.group(0) if chart_id in valid_set else ""

    cleaned = _CHART_PLACEHOLDER_RE.sub(_replace, text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()
