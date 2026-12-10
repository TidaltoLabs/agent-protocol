/** 协议校验错误码 */
export type ProtocolErrorCode =
  | "UNKNOWN_EVENT_TYPE"
  | "MISSING_SEQ"
  | "INVALID_JSON_PAYLOAD";

/** SSE 帧或协议载荷校验异常（与 Python 端同源） */
export class ProtocolValidationError extends Error {
  readonly errorCode: ProtocolErrorCode;

  constructor(errorCode: ProtocolErrorCode, message: string) {
    super(`[${errorCode}] ${message}`);
    this.name = "ProtocolValidationError";
    this.errorCode = errorCode;
  }
}
