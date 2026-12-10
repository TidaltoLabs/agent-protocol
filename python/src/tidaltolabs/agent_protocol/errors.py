"""协议校验异常定义模块。"""

from __future__ import annotations


class ProtocolValidationError(ValueError):
    """SSE 帧或协议载荷校验失败时抛出的同源异常。"""

    def __init__(self, error_code: str, message: str) -> None:
        """初始化异常实例，附带跨语言一致的 error_code。"""
        self.error_code = error_code
        super().__init__(f"[{error_code}] {message}")
