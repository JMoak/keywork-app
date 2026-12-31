import type {
  CacheMiss,
  ChildOutcome,
  ContextInjection,
  ForkOrigin,
  MemoryDecision,
  OutcomeMark,
  PermissionAsk,
  PermissionDecision,
  PromptOrigin,
  QueuedPrompt,
  RefusedCall,
  SessionState,
  SpillReference,
  SummaryKind,
  ToolFact,
  TurnOutcome,
  Usage,
} from "@keywork-app/protocol";

export interface SessionProjection {
  readonly entries: readonly TranscriptEntry[];
  readonly running: Readonly<Record<string, number>>;
  readonly streaming: number | undefined;
  readonly turn: LiveTurn | undefined;
  readonly queue: readonly QueuedPrompt[];
  readonly decisions: Readonly<Record<string, PermissionDecision>>;
  readonly preset: string | undefined;
  readonly mode: string | undefined;
  readonly standing: SessionState | undefined;
  readonly usage: UsageLedger;
  readonly injections: readonly ContextInjection[];
  readonly memoryDecisions: readonly MemoryDecision[];
  readonly diagnostics: Readonly<Record<string, number>>;
  readonly summaries: Readonly<Record<string, SummaryKind>>;
  readonly flushes: Readonly<Record<string, readonly string[]>>;
  readonly outcomes: Readonly<Record<string, OutcomeMark>>;
  readonly delivered?: boolean | undefined;
  readonly forkedFrom?: ForkOrigin;
  readonly lastError: string | undefined;
  readonly lastEventId: number | undefined;
}

export interface LiveTurn {
  readonly startedAt: string;
  readonly userText: string;
  readonly origin?: PromptOrigin;
}

export interface UsageLedger {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadInputTokens: number;
  readonly cacheCreationInputTokens: number;
  readonly lastTurnContextTokens: number;
  readonly turns: number;
  readonly unpricedTurns: number;
  readonly costUsd: number;
  readonly cacheMiss?: CacheMiss;
}

export type TranscriptEntry =
  | UserEntry
  | AssistantEntry
  | ThinkingEntry
  | ToolEntry
  | NoticeEntry
  | FlushEntry
  | EndingEntry;

export interface UserEntry {
  readonly kind: "user";
  readonly text: string;
  readonly entryId?: string;
  readonly origin?: PromptOrigin;
  readonly replay: boolean;
}

export interface AssistantEntry {
  readonly kind: "assistant";
  readonly text: string;
  readonly replay: boolean;
  readonly settled: boolean;
}

export interface ThinkingEntry {
  readonly kind: "thinking";
  readonly text: string;
  readonly replay: boolean;
  readonly sealed?: true;
}

export interface FlushEntry {
  readonly kind: "flush";
  readonly text: string;
  readonly facts: readonly string[];
  readonly replay: boolean;
  readonly settled: boolean;
}

export interface ToolEntry {
  readonly kind: "tool";
  readonly run: ToolRun;
}

export type TurnEnding = Exclude<TurnOutcome, "completed">;

export interface EndingEntry {
  readonly kind: "ending";
  readonly outcome: TurnEnding;
  readonly text: string;
  readonly prompt: string | undefined;
  readonly replay: boolean;
  /**
   * The turn ended only to make way for words sent into the work (since contract 1.49): nothing
   * was stopped, so a surface may draw no line for it.
   */
  readonly madeWay?: true;
}

export type NoticeLevel = "info" | "error" | "progress";

export interface NoticeEntry {
  readonly kind: "notice";
  readonly emptyReply?: true;
  readonly level: NoticeLevel;
  readonly text: string;
  readonly entryId?: string;
}

export type ToolPhase =
  | "proposed"
  | "asking"
  | "running"
  | "done"
  | "failed"
  | "refused"
  | "skipped";

export interface ToolRun {
  readonly callId: string;
  readonly name: string;
  readonly subject: string;
  readonly args: string;
  readonly replay: boolean;
  readonly phase: ToolPhase;
  readonly startedAt: string | undefined;
  readonly live: string | undefined;
  readonly streamed?: string | undefined;
  readonly exitNote?: string | undefined;
  readonly stopped?: boolean | undefined;
  readonly reason: string | undefined;
  readonly durationMs: number | undefined;
  readonly askedAt: string | undefined;
  readonly waitedMs: number | undefined;
  readonly outputChars: number | undefined;
  readonly detail: readonly string[] | undefined;
  readonly spill: SpillReference | undefined;
  readonly decision: PermissionDecision | undefined;
  readonly ask: PermissionAsk | undefined;
  readonly child: ChildMark | undefined;
  readonly recall: MemoryDecision | undefined;
  readonly fact?: ToolFact | undefined;
}

export interface ChildMark {
  readonly title: string;
  readonly sessionId: string | undefined;
  readonly bot: string | undefined;
  readonly outcome: ChildOutcome | undefined;
  readonly usage: Usage | undefined;
  readonly costNanos: number | undefined;
  readonly refused: readonly RefusedCall[] | undefined;
}

export type ChildState = "running" | "skipped" | ChildOutcome;

export const emptyUsage: UsageLedger = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  lastTurnContextTokens: 0,
  turns: 0,
  unpricedTurns: 0,
  costUsd: 0,
};

export const emptyProjection: SessionProjection = {
  entries: [],
  running: {},
  streaming: undefined,
  turn: undefined,
  queue: [],
  decisions: {},
  preset: undefined,
  mode: undefined,
  standing: undefined,
  usage: emptyUsage,
  injections: [],
  memoryDecisions: [],
  diagnostics: {},
  summaries: {},
  flushes: {},
  outcomes: {},
  lastError: undefined,
  lastEventId: undefined,
};

export function summaryKindOf(
  projection: Pick<SessionProjection, "summaries">,
  entry: TranscriptEntry,
): SummaryKind | undefined {
  return entry.kind === "user" && entry.entryId !== undefined
    ? projection.summaries[entry.entryId]
    : undefined;
}
