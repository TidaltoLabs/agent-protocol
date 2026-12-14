"""协议校验异常定义模块。"""

from __future__ import annotations

from typing import Literal

ProtocolErrorCode = Literal[
    "UNKNOWN_EVENT_TYPE",
    "MISSING_SEQ",
    "INVALID_JSON_PAYLOAD",
    "INVALID_TRANSITION",
]


class ProtocolValidationError(ValueError):
    """SSE 帧或协议载荷校验失败时抛出的同源异常。"""

    def __init__(self, error_code: ProtocolErrorCode | str, message: str) -> None:
        """初始化异常实例，附带跨语言一致的 error_code。"""
        self.error_code = error_code
        super().__init__(f"[{error_code}] {message}")


class InvalidTransitionError(ProtocolValidationError):
    """水平触发状态机发生未授权阶段跃迁或终态出边时抛出的同源异常。"""

    def __init__(self, from_phase: str, to_phase: str, message: str | None = None) -> None:
        """初始化非法跃迁异常实例，保留来源阶段与目标阶段。"""
        self.from_phase = from_phase
        self.to_phase = to_phase
        detail = message or f"不允许从阶段 {from_phase!r} 跃迁至 {to_phase!r}"
        super().__init__("INVALID_TRANSITION", detail)
