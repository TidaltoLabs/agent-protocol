/** 消息角色 */
export type MessageRole = "system" | "user" | "assistant" | "tool";

export interface TextBlock {
  type: "text";
  text: string;
}

export interface ThinkingBlock {
  type: "thinking";
  thinking: string;
  signature?: string | null;
}

export interface ToolCallBlock {
  type: "tool_call";
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResultBlock {
  type: "tool_result";
  callId: string;
  name: string;
  content: string;
  isError: boolean;
}

export interface ImageBlock {
  type: "image";
  url?: string | null;
  base64?: string | null;
  mimeType: string;
}

export interface ArtifactRefBlock {
  type: "artifact_ref";
  taskUid: string;
  taskType: string;
  title: string;
  status: string;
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
  id?: string | null;
  role: MessageRole;
  blocks: ContentBlock[];
  createdAt?: string | null;
  metadata?: Record<string, unknown>;
}
