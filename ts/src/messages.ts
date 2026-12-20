/** 消息角色 */
export type MessageRole = "system" | "user" | "assistant" | "tool";

/** 工具返回结果来源分类常量列表（与 Python `TOOL_RESULT_KINDS` 严格同源） */
export const TOOL_RESULT_KINDS = [
  "executed",
  "hitl_waiting",
  "hitl_sibling_skipped",
  "cancelled",
  "aborted",
  "pairing_repaired"
] as const;

/** 工具返回结果来源分类 */
export type ToolResultKind = (typeof TOOL_RESULT_KINDS)[number];

export interface TextBlock {
  readonly type: "text";
  readonly text: string;
}

export interface ThinkingBlock {
  readonly type: "thinking";
  readonly thinking: string;
  readonly signature?: string | null;
}

export interface ToolCallBlock {
  readonly type: "tool_call";
  readonly callId: string;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  /** 可选思考/推理签名透传（如 Gemini thoughtSignature） */
  readonly signature?: string | null;
}

export interface ToolResultBlock {
  readonly type: "tool_result";
  readonly callId: string;
  readonly name: string;
  readonly content: string;
  readonly isError: boolean;
  /** 可选工具结果来源分类（缺省时不输出 resultKind 键，保障存量向后兼容） */
  readonly resultKind?: ToolResultKind | null;
}

export interface ImageBlock {
  readonly type: "image";
  readonly url?: string | null;
  readonly base64?: string | null;
  readonly mimeType: string;
}

export interface ArtifactRefBlock {
  readonly type: "artifact_ref";
  readonly taskUid: string;
  readonly taskType: string;
  readonly title: string;
  readonly status: string;
}

export type ContentBlock =
  | TextBlock
  | ThinkingBlock
  | ToolCallBlock
  | ToolResultBlock
  | ImageBlock
  | ArtifactRefBlock;

/** 跨模型、跨轮次统一消息载体 */
export interface CanonicalMessage {
  readonly id?: string | null;
  readonly role: MessageRole;
  readonly blocks: readonly ContentBlock[];
  readonly createdAt?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}
