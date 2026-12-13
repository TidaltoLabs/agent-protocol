import type { TurnPhase } from "./phases.js";
import type { GuardSource } from "./tasks.js";

export type TurnAuditStatus = "succeeded" | "failed" | "cancelled" | "hitl_paused" | "refused";

export type ToolAuditStatus = "ok" | "warn" | "error" | "cached" | "blocked";

export interface TurnAuditRecord {
  runId: string;
  conversationUid: string;
  userId: string;
  principal?: string | null;
  mode: string;
  status: TurnAuditStatus;
  finishReason?: string | null;
  reasonDetail?: string | null;
  totalSteps: number;
  toolCallCount: number;
  subagentCount: number;
  latencyMs: number;
  ttftMs?: number | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
  modelSlot?: string | null;
  providerId?: string | null;
  system1Ready: boolean;
  guardVerdict?: string | null;
  guardSource?: GuardSource | null;
  guardLatencyMs: number;
  fastLaneRoute?: string | null;
  compactedLayers: string[];
  trippedScopes: string[];
  errorCode?: string | null;
  errorMessage?: string | null;
  phase?: TurnPhase | null;
  transitionCount?: number;
  telemetry: Record<string, unknown>;
  createdAt?: string | null;
}

export interface ToolAuditRecord {
  auditUid: string;
  runId: string;
  conversationUid: string;
  messageUid?: string | null;
  userId: string;
  mode: string;
  stepId: string;
  parentStepId?: string | null;
  subagentId?: string | null;
  phase: string;
  toolName: string;
  pack: string;
  riskLevel: string;
  status: ToolAuditStatus;
  ok: boolean;
  masked: boolean;
  guardPassed?: boolean | null;
  retryCount: number;
  latencyMs: number;
  errorCode?: string | null;
  rejectReason?: string | null;
  argsSummary: Record<string, unknown>;
  resultSummary: Record<string, unknown>;
  metadata: Record<string, unknown>;
  createdAt?: string | null;
}
