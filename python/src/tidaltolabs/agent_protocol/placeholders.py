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


def extract_artifact_placeholders(text: str) -> list[ArtifactPlaceholder]:
    """按出现顺序提取正文中的 `[[artifact:<type>:<id>]]` 占位符列表。"""
    if not text:
        return []
    return [
        ArtifactPlaceholder(artifact_type=m.group(1), artifact_id=m.group(2))
        for m in _ARTIFACT_PLACEHOLDER_RE.finditer(text)
    ]


def strip_dangling_artifact_placeholders(text: str, valid_artifacts: Iterable[str]) -> str:
    """移除正文中未匹配已发射自定义交付物（支持 `<type>:<id>` 或 `<id>`）的悬空锚点。"""
    if not text:
        return ""
    valid_set = set(valid_artifacts)

    def _replace(match: re.Match[str]) -> str:
        artifact_type = match.group(1)
        artifact_id = match.group(2)
        if f"{artifact_type}:{artifact_id}" in valid_set or artifact_id in valid_set:
            return match.group(0)
        return ""

    cleaned = _ARTIFACT_PLACEHOLDER_RE.sub(_replace, text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()
