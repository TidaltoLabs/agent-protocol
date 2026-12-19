"""正文图表与自定义交付物占位符 `[[chart:<id>]]`、`[[artifact:<type>:<id>]]` 解析与悬空清理工具。"""

from __future__ import annotations

import re
from collections.abc import Iterable

from tidaltolabs.agent_protocol.messages import ProtocolModel

_CHART_PLACEHOLDER_RE = re.compile(r"\[\[chart:([A-Za-z0-9_-]+)\]\]")
_ARTIFACT_PLACEHOLDER_RE = re.compile(r"\[\[artifact:([A-Za-z0-9_-]+):([A-Za-z0-9_.-]+)(?:\|[^\]\r\n]*)?\]\]")


class ArtifactPlaceholder(ProtocolModel):
    """正文中内联引用的自定义交付物锚点结构。"""

    artifact_type: str
    artifact_id: str


def extract_chart_placeholders(text: str) -> list[str]:
    """按出现顺序提取正文中的 `[[chart:<id>]]` 图表标识列表。"""
    if not text:
        return []
    return _CHART_PLACEHOLDER_RE.findall(text)


def strip_dangling_chart_placeholders(text: str, valid_chart_ids: Iterable[str]) -> str:
    """移除正文中没有对应已发射图表载荷的悬空 `[[chart:<id>]]` 占位符。

    仅在实际移除了悬空占位符时折叠多余空行并去除首尾空白；未发生删除时原样返回 `text`。
    """
    if not text:
        return ""
    valid_set = set(valid_chart_ids)
    removed = False

    def _replace(match: re.Match[str]) -> str:
        nonlocal removed
        chart_id = match.group(1)
        if chart_id in valid_set:
            return match.group(0)
        removed = True
        return ""

    cleaned = _CHART_PLACEHOLDER_RE.sub(_replace, text)
    if not removed:
        return text
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def extract_artifact_placeholders(text: str) -> list[ArtifactPlaceholder]:
    """按出现顺序提取正文中的 `[[artifact:<type>:<id>]]` 占位符列表。"""
    if not text:
        return []
    return [
        ArtifactPlaceholder(artifact_type=m.group(1), artifact_id=m.group(2))
        for m in _ARTIFACT_PLACEHOLDER_RE.finditer(text)
    ]


def strip_dangling_artifact_placeholders(text: str, valid_artifacts: Iterable[str]) -> str:
    """移除正文中未匹配已发射自定义交付物（支持 `<type>:<id>` 或 `<id>`）的悬空锚点。

    仅在实际移除了悬空锚点时折叠多余空行并去除首尾空白；未发生删除时原样返回 `text`。
    """
    if not text:
        return ""
    valid_set = set(valid_artifacts)
    removed = False

    def _replace(match: re.Match[str]) -> str:
        nonlocal removed
        artifact_type = match.group(1)
        artifact_id = match.group(2)
        if f"{artifact_type}:{artifact_id}" in valid_set or artifact_id in valid_set:
            return match.group(0)
        removed = True
        return ""

    cleaned = _ARTIFACT_PLACEHOLDER_RE.sub(_replace, text)
    if not removed:
        return text
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()
