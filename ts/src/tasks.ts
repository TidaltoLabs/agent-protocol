export type TaskStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "interrupted";

export type HitlKind = "clarification" | "approval" | "form";

export type GuardSource = "rule" | "decision_model" | "llm_fallback" | "fail_open";

export interface TurnUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
  cacheHitPct?: number | null;
}

export interface ArtifactRef {
  artifactUid: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  expiresAt?: string | null;
  downloadUrl?: string | null;
}

export interface AsyncTaskRecord {
  taskUid: string;
  taskType: string;
  title: string;
  status: TaskStatus;
  stage?: string | null;
  progressPct: number;
  conversationUid?: string | null;
  artifact?: ArtifactRef | null;
  summaryPayload?: Record<string, unknown>;
  errorMessage?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface HitlOption {
  id: string;
  label: string;
  description?: string | null;
  metadata?: Record<string, unknown>;
}

export interface HitlRequestPayload {
  requestId: string;
  kind: HitlKind;
  prompt: string;
  options: HitlOption[];
  metadata?: Record<string, unknown>;
}

export interface DecisionTelemetry {
  system1Ready: boolean;
  guardSource: GuardSource;
  guardLatencyMs: number;
  fastLaneRoute?: string | null;
  subagentRoutingMode?: string | null;
  routedPacks: string[];
  compactedLayers: string[];
  breakerTrippedScopes: string[];
}
