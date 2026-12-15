import type { TurnPhase } from "./phases.js";
import type { AsyncTaskRecord, HitlRequestPayload } from "./tasks.js";

export type { TurnPhase };

export type TurnSnapshotStatus =
  | "idle"
  | "streaming"
  | "awaiting_hitl"
  | "completed"
  | "cancelled"
  | "refused"
  | "error";

export interface TransitionRecord {
  fromPhase: TurnPhase;
  toPhase: TurnPhase;
  step: number;
  reason?: string;
  timestampMs?: number | null;
  metadata?: Record<string, unknown>;
}

export interface SnapshotSubagentStepRecord {
  stepId: string;
  subagentId: string;
  subagentTitle: string;
  title: string;
  status: "running" | "ok" | "error" | "cached" | "blocked" | "warn";
  stepIndex?: number | null;
  phase?: string | null;
  category?: string | null;
  summary?: string | null;
  toolName?: string | null;
  latencyMs?: number | null;
  ok?: boolean | null;
  errorCode?: string | null;
  argsSummary?: Record<string, unknown> | null;
  resultSummary?: Record<string, unknown> | null;
}

export interface SnapshotStepRetryRecord {
  attempt: number;
  maxAttempts: number;
  reasonCode: string;
  reasonText?: string;
  fixHint?: string;
}

export interface SnapshotStepRecord {
  stepId: string;
  toolName: string;
  title: string;
  stage?: string | null;
  stepIndex?: number | null;
  phase?: string | null;
  category?: string | null;
  toolCallId?: string | null;
  parentStepId?: string | null;
  subagentId?: string | null;
  subagentTitle?: string | null;
  status: "running" | "ok" | "error" | "cached" | "blocked" | "warn";
  latencyMs?: number;
  ok?: boolean | null;
  summary?: string | null;
  errorCode?: string | null;
  argsSummary?: Record<string, unknown> | null;
  resultSummary?: Record<string, unknown> | null;
  masked?: boolean;
  hidden?: boolean;
  isMeta?: boolean;
  retries?: SnapshotStepRetryRecord[];
  subagentSteps?: SnapshotSubagentStepRecord[];
}

export interface CustomArtifactRecord {
  artifactId: string;
  artifactType: string;
  title: string;
  data: Record<string, unknown>;
  schemaVersion?: string | null;
  metadata?: Record<string, unknown>;
}

export interface TurnSnapshot {
  runId: string;
  conversationUid: string;
  mode: string;
  status: TurnSnapshotStatus;
  finishReason?: string | null;
  reasonDetail?: string | null;
  thinkingText: string;
  thinkingElapsedMs: number;
  content: string;
  cleanContent: string;
  steps: SnapshotStepRecord[];
  charts: Array<Record<string, unknown>>;
  customArtifacts: CustomArtifactRecord[];
  evidenceTables: Array<Record<string, unknown>>;
  citations: Array<Record<string, unknown>>;
  sqlTrace?: Record<string, unknown> | null;
  evidenceMeta: Record<string, unknown>;
  contextCompacted?: Record<string, unknown> | null;
  pendingHitl?: HitlRequestPayload | null;
  tasks: AsyncTaskRecord[];
  usage: Record<string, unknown>;
  telemetry?: Record<string, unknown> | null;
  totalMs?: number | null;
  totalSteps?: number | null;
  error?: Record<string, unknown> | null;
  phase?: TurnPhase | null;
  transitions?: TransitionRecord[];
}
