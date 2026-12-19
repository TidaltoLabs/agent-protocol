/** 消息角色 */
export type MessageRole = "system" | "user" | "assistant" | "tool";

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
