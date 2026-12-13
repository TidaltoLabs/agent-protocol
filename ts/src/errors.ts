/** 协议校验错误码 */
export type ProtocolErrorCode =
  | "UNKNOWN_EVENT_TYPE"
  | "MISSING_SEQ"
  | "INVALID_JSON_PAYLOAD"
  | "INVALID_TRANSITION";

/** SSE 帧或协议载荷校验异常（与 Python 端同源） */
export class ProtocolValidationError extends Error {
  readonly errorCode: ProtocolErrorCode;

  constructor(errorCode: ProtocolErrorCode, message: string) {
    super(`[${errorCode}] ${message}`);
    this.name = "ProtocolValidationError";
    this.errorCode = errorCode;
  }
}

/** 水平触发状态机发生未授权阶段跃迁或终态出边时抛出的同源异常 */
export class InvalidTransitionError extends ProtocolValidationError {
  readonly fromPhase: string;
  readonly toPhase: string;

  constructor(fromPhase: string, toPhase: string, message?: string) {
    super("INVALID_TRANSITION", message ?? `不允许从阶段 ${fromPhase} 跃迁至 ${toPhase}`);
    this.name = "InvalidTransitionError";
    this.fromPhase = fromPhase;
    this.toPhase = toPhase;
  }
}
