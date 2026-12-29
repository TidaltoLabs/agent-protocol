import { PROTOCOL_SCHEMA } from "./_schema.generated.js";
import type { TurnPhase } from "./phases.js";
import type {
  ArtifactRef,
  HitlFormField,
  HitlKind,
  HitlOption,
  TaskStatus
} from "./tasks.js";

/** SSE v1 合法事件类型白名单（19 类，派生自单一事实源 Schema） */
export const ALLOWED_EVENTS = PROTOCOL_SCHEMA.$defs.SseEventType.enum;

export type SseEventType = (typeof ALLOWED_EVENTS)[number];

/** 回合结束原因 7 枚举常量列表（派生自单一事实源 Schema） */
export const FINISH_REASONS = PROTOCOL_SCHEMA.$defs.FinishReason.enum;

export type FinishReason = (typeof FINISH_REASONS)[number];

/** `done.usage` 标准化可选用量结构（保留扩展键兼容，严格 camelCase） */
export interface DoneUsage {
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly totalTokens?: number;
  readonly cachedTokens?: number;
  readonly reasoningTokens?: number;
  readonly cacheHitPct?: number | null;
  readonly [key: string]: unknown;
}

export interface SsePayloadBase {
  readonly seq: number;
  readonly [key: string]: unknown;
}

export interface RunStartedPayload extends SsePayloadBase {
  readonly runId: string;
  readonly conversationUid: string;
  readonly mode: string;
  readonly resumedFromSeq?: number | null;
  /** v1.3 可选 Checkpoint 溯源字段（缺省时与 v1.2.0 线缆格式完全一致） */
  readonly runtimeKey?: string | null;
  readonly checkpointId?: string | null;
  readonly checkpointSha?: string | null;
}

export interface ThinkingDeltaPayload extends SsePayloadBase {
  readonly delta: string;
  /** 事件级透传元信息，TurnSnapshot 不单独持久化 */
  readonly stepId?: string | null;
  readonly elapsedMs?: number | null;
  readonly done?: boolean;
  /** 可选 thinking 签名透传，用于跨轮无损上下文回放 */
  readonly signature?: string | null;
}

export interface ContentDeltaPayload extends SsePayloadBase {
  readonly delta: string;
}

export interface ContentResetPayload extends SsePayloadBase {
  readonly reason?: string | null;
}

export interface ContextCompactedPayload extends SsePayloadBase {
  readonly beforeTokens: number;
  readonly afterTokens: number;
  readonly keptMessages?: number;
}

export interface StepStartPayload extends SsePayloadBase {
  readonly stepId: string;
  readonly toolName: string;
  readonly title: string;
  readonly stage?: string | null;
  readonly stepIndex?: number | null;
  readonly phase?: string | null;
  readonly category?: string | null;
  readonly toolCallId?: string | null;
  readonly argsSummary?: Readonly<Record<string, unknown>> | null;
  readonly parentStepId?: string | null;
  readonly subagentId?: string | null;
  readonly subagentTitle?: string | null;
  readonly hidden?: boolean;
  readonly isMeta?: boolean;
}

export interface StepRetryPayload extends SsePayloadBase {
  readonly stepId: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly reasonCode: string;
  readonly reasonText?: string;
  readonly fixHint?: string;
}

export interface StepEndPayload extends SsePayloadBase {
  readonly stepId: string;
  readonly status: "ok" | "error" | "cached" | "blocked" | "warn";
  readonly latencyMs: number;
  readonly summary?: string | null;
  readonly errorCode?: string | null;
  readonly ok?: boolean | null;
  readonly toolCallId?: string | null;
  readonly resultSummary?: Readonly<Record<string, unknown>> | null;
  readonly masked?: boolean;
  readonly parentStepId?: string | null;
  readonly subagentId?: string | null;
  readonly subagentTitle?: string | null;
}

export interface SubagentStepPayload extends SsePayloadBase {
  readonly parentStepId: string;
  readonly subagentId: string;
  readonly subagentTitle: string;
  readonly stepId: string;
  readonly status: "running" | "ok" | "error" | "cached" | "blocked" | "warn";
  readonly title: string;
  readonly stepIndex?: number | null;
  readonly phase?: string | null;
  readonly category?: string | null;
  readonly summary?: string | null;
  readonly toolName?: string | null;
  readonly latencyMs?: number | null;
  readonly ok?: boolean | null;
  readonly errorCode?: string | null;
  readonly argsSummary?: Readonly<Record<string, unknown>> | null;
  readonly resultSummary?: Readonly<Record<string, unknown>> | null;
}

export interface ChartArtifactPayload extends SsePayloadBase {
  readonly chartId: string;
  readonly chartType: string;
  readonly title: string;
  readonly option: Readonly<Record<string, unknown>>;
  readonly diagramCode?: string | null;
}

export interface CustomArtifactPayload extends SsePayloadBase {
  readonly artifactId: string;
  readonly artifactType: string;
  readonly title: string;
  readonly mode: "replace" | "merge" | "append";
  readonly data: Readonly<Record<string, unknown>>;
  readonly schemaVersion?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface EvidenceTablePayload<
  TMeta extends Record<string, unknown> = Record<string, unknown>
> extends SsePayloadBase {
  readonly tableId: string;
  readonly title: string;
  readonly columns: readonly string[];
  readonly rows: readonly (Readonly<Record<string, unknown>> | readonly unknown[])[];
  readonly totalRows: number;
  readonly truncated?: boolean;
  readonly maskedColumns?: readonly string[];
  readonly metadata?: Readonly<TMeta>;
}

export interface EvidenceMetaPayload<
  TMeta extends Record<string, unknown> = Record<string, unknown>
> extends SsePayloadBase {
  readonly citations?: readonly Readonly<Record<string, unknown>>[];
  readonly metadata?: Readonly<TMeta>;
}

export interface HitlRequestEventPayload extends SsePayloadBase {
  readonly requestId: string;
  readonly kind: HitlKind;
  readonly prompt: string;
  readonly entityType?: string | null;
  readonly options: readonly HitlOption[];
  readonly multiSelect?: boolean;
  readonly fields?: readonly HitlFormField[];
  readonly initialValues?: Readonly<Record<string, unknown>>;
  readonly submitLabel?: string | null;
  readonly allowCustomInput?: boolean;
  readonly customInputLabel?: string | null;
  readonly customInputPlaceholder?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface AsyncTaskCreatedPayload extends SsePayloadBase {
  readonly taskUid: string;
  readonly taskType: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly summaryPayload?: Readonly<Record<string, unknown>>;
}

export interface AsyncTaskUpdatedPayload extends SsePayloadBase {
  readonly taskUid: string;
  readonly status: TaskStatus;
  readonly stage?: string | null;
  readonly progressPct?: number | null;
  readonly artifact?: ArtifactRef | null;
  readonly errorMessage?: string | null;
}

export interface PhaseChangedPayload extends SsePayloadBase {
  readonly fromPhase: TurnPhase;
  readonly toPhase: TurnPhase;
  readonly step?: number;
  readonly reason?: string;
  readonly isSubagent?: boolean;
  readonly subagentId?: string | null;
  readonly timestampMs?: number | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface DonePayload extends SsePayloadBase {
  readonly finishReason: FinishReason;
  readonly reasonDetail?: string | null;
  readonly usage: DoneUsage;
  readonly telemetry?: Readonly<Record<string, unknown>> | null;
  readonly totalMs?: number | null;
  readonly totalSteps?: number | null;
  /** 事件级透传审计主键元信息，TurnSnapshot 不单独持久化 */
  readonly auditId?: number | null;
  /** v1.3 可选 Checkpoint 溯源字段（缺省时与 v1.2.0 线缆格式完全一致） */
  readonly runtimeKey?: string | null;
  readonly checkpointId?: string | null;
  readonly checkpointSha?: string | null;
}

export interface ErrorPayload extends SsePayloadBase {
  readonly errorCode: string;
  readonly message: string;
  readonly retryable: boolean;
}

/** 19 类 SSE v1 事件名到强类型负载的精确映射表 */
export interface SseEventPayloadMap {
  readonly run_started: RunStartedPayload;
  readonly thinking_delta: ThinkingDeltaPayload;
  readonly content_delta: ContentDeltaPayload;
  readonly content_reset: ContentResetPayload;
  readonly context_compacted: ContextCompactedPayload;
  readonly step_start: StepStartPayload;
  readonly step_retry: StepRetryPayload;
  readonly step_end: StepEndPayload;
  readonly subagent_step: SubagentStepPayload;
  readonly chart: ChartArtifactPayload;
  readonly custom_artifact: CustomArtifactPayload;
  readonly evidence_table: EvidenceTablePayload;
  readonly evidence_meta: EvidenceMetaPayload;
  readonly hitl_request: HitlRequestEventPayload;
  readonly async_task_created: AsyncTaskCreatedPayload;
  readonly async_task_updated: AsyncTaskUpdatedPayload;
  readonly phase_changed: PhaseChangedPayload;
  readonly done: DonePayload;
  readonly error: ErrorPayload;
}

export type SseEventPayload = SseEventPayloadMap[SseEventType];

/** 指定事件名对应的单帧强类型契约 */
export interface SseEventFrameFor<K extends SseEventType> {
  readonly event: K;
  readonly seq: number;
  readonly payload: SseEventPayloadMap[K];
}

/** 19 联判别联合事件帧：支持通过 `switch (frame.event)` 精确收窄 `frame.payload` */
export type SseEventFrame = {
  [K in SseEventType]: SseEventFrameFor<K>;
}[SseEventType];
