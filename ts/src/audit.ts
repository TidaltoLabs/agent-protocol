import type { TurnPhase } from "./phases.js";
import type { GuardSource } from "./tasks.js";

export type TurnAuditStatus = "succeeded" | "failed" | "cancelled" | "hitl_paused" | "refused";

export type ToolAuditStatus = "ok" | "warn" | "error" | "cached" | "blocked";

export interface TurnAuditRecord {
  readonly runId: string;
  readonly conversationUid: string;
  readonly userId: string;
  readonly principal?: string | null;
  readonly mode: string;
  readonly status: TurnAuditStatus;
  readonly finishReason?: string | null;
  readonly reasonDetail?: string | null;
  readonly totalSteps: number;
  readonly toolCallCount: number;
  readonly subagentCount: number;
  readonly latencyMs: number;
  readonly ttftMs?: number | null;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly cachedTokens: number;
  readonly reasoningTokens?: number;
  readonly modelSlot?: string | null;
  readonly providerId?: string | null;
  readonly system1Ready: boolean;
  readonly guardVerdict?: string | null;
  readonly guardSource?: GuardSource | null;
  readonly guardLatencyMs: number;
  readonly fastLaneRoute?: string | null;
  readonly compactedLayers: readonly string[];
  readonly trippedScopes: readonly string[];
  readonly errorCode?: string | null;
  readonly errorMessage?: string | null;
  readonly phase?: TurnPhase | null;
  readonly transitionCount?: number;
  readonly telemetry: Readonly<Record<string, unknown>>;
  /** v1.3 可选 Checkpoint 溯源字段 */
  readonly runtimeKey?: string | null;
  readonly checkpointId?: string | null;
  readonly checkpointSha?: string | null;
  readonly createdAt?: string | null;
}

export interface ToolAuditRecord {
  readonly auditUid: string;
  readonly runId: string;
  readonly conversationUid: string;
  readonly messageUid?: string | null;
  readonly userId: string;
  readonly mode: string;
  readonly stepId: string;
  readonly parentStepId?: string | null;
  readonly subagentId?: string | null;
  readonly phase: string;
  readonly toolName: string;
  readonly pack: string;
  readonly riskLevel: string;
  readonly status: ToolAuditStatus;
  readonly ok: boolean;
  readonly masked: boolean;
  readonly guardPassed?: boolean | null;
  readonly retryCount: number;
  readonly latencyMs: number;
  readonly errorCode?: string | null;
  readonly rejectReason?: string | null;
  readonly argsSummary: Readonly<Record<string, unknown>>;
  readonly resultSummary: Readonly<Record<string, unknown>>;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly createdAt?: string | null;
}
