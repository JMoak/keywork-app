import type { ChildFinished, ChildStarted } from "./children.ts";
import type { CacheMiss, SendBehavior, SessionState } from "./controls.ts";
import type {
  CreatureChanged,
  CreatureHandoffChange,
  CreatureTalking,
  CreatureWorksiteChange,
  PromptOrigin,
} from "./creatures.ts";
import type { MemoryDecision } from "./decisions.ts";
import type { CreatureDeliveryChange } from "./deliveries.ts";
import type { FeedChange } from "./feed.ts";
import type { HonourChange } from "./honours.ts";
import type { CreatureLedgerChange } from "./ledger.ts";
import type {
  MeshGrantChange,
  MeshListenerChange,
  MeshPairChange,
  MeshPairingChange,
  MeshPeersChange,
  MeshRevocationChange,
  MeshWalk,
} from "./mesh.ts";
import type { ModelFallback, ModelsChanged, ModelWaitChange } from "./models.ts";
import type {
  DigestChanged,
  NoticeArrival,
  NotificationSettingsChanged,
  QuietChanged,
} from "./notifications.ts";
import type { AskScope, DenyReason, OfferedAnswer, PermissionRule } from "./permissions.ts";
import type { CreaturePromises } from "./promises.ts";
import type { Question, QuestionAnswers } from "./questions.ts";
import type { RoutineChecked, RoutineFinished, RoutineFired, RoutineNeeds } from "./routines.ts";
import type { SceneChange } from "./scenes.ts";
import type { CompactionEntry } from "./sessions.ts";
import type { ShowArranged, ShowChanged, ShowProposed, ShowReady, ShowSettled } from "./show.ts";
import type { WorkshopChange, WorkshopRaise } from "./workshops.ts";
import type { SurfaceKind } from "./workspace.ts";

export const engineEventTypes = [
  "turn.started",
  "turn.delta",
  "turn.completed",
  "turn.interrupted",
  "turn.waiting",
  "turn.resumed",
  "queue.changed",
  "tool.started",
  "tool.output",
  "tool.finished",
  "gate.ask",
  "gate.permission",
  "gate.preset",
  "session.mode",
  "context.injected",
  "memory.decided",
  "model.fallback",
  "child.started",
  "child.finished",
  "diagnostics.published",
  "shell.reset",
  "extension.notice",
  "engine.error",
] as const;

export type EngineEventType = (typeof engineEventTypes)[number];

export const serverEventTypes = [
  "memory.inbox",
  "session.state",
  "surface.changed",
  "session.tree",
  "changes.updated",
  "workspace.changed",
  "session.removed",
  "session.restored",
  "session.settled",
  "creature.changed",
  "creature.handoff",
  "creature.ledger",
  "creature.worksites",
  "creature.honours",
  "creature.scenes",
  "creature.promises",
  "creature.deliveries",
  "creature.talking",
  "feed.item",
  "model.wait",
  "routine.fired",
  "routine.finished",
  "routine.needs",
  "routine.checked",
  "workshop.changed",
  "workshop.raising",
  "models.changed",
  "jobs.changed",
  "mesh.listener",
  "mesh.pairing",
  "mesh.pair",
  "mesh.grant",
  "mesh.revocation",
  "mesh.walked",
  "mesh.peers",
  "show.proposed",
  "show.changed",
  "show.settled",
  "show.arranged",
  "show.ready",
  "notifications.notice",
  "notifications.quiet",
  "notifications.digest",
  "notifications.settings",
] as const;

export type ServerEventType = (typeof serverEventTypes)[number];

export const ranchEventTypes = [
  "creature.changed",
  "routine.fired",
  "routine.finished",
  "workshop.changed",
  "models.changed",
  "mesh.listener",
  "mesh.pairing",
  "mesh.pair",
  "mesh.grant",
  "mesh.revocation",
  "mesh.walked",
  "mesh.peers",
] as const satisfies readonly ServerEventType[];

export type RanchEventType = (typeof ranchEventTypes)[number];

export const eventTypes = [...engineEventTypes, ...serverEventTypes] as const;

export type EventType = EngineEventType | ServerEventType;

export const processLevelSessionId = "";

export interface ServerPayloads {
  "memory.inbox": InboxTally;
  "session.state": SessionState;
  "surface.changed": { kind: SurfaceKind };
  "session.tree": TreeChange;
  "changes.updated": ChangesUpdate;
  "workspace.changed": WorkspaceChanged;
  "session.removed": SessionRemoval;
  "session.restored": SessionRemoval;
  "session.settled": SessionSettlement;
  "creature.changed": CreatureChanged;
  "creature.handoff": CreatureHandoffChange;
  "creature.ledger": CreatureLedgerChange;
  "creature.worksites": CreatureWorksiteChange;
  "creature.honours": HonourChange;
  "creature.scenes": SceneChange;
  "creature.promises": CreaturePromises;
  "creature.deliveries": CreatureDeliveryChange;
  "creature.talking": CreatureTalking;
  "feed.item": FeedChange;
  "model.wait": ModelWaitChange;
  "routine.fired": RoutineFired;
  "routine.finished": RoutineFinished;
  "routine.needs": RoutineNeeds;
  "routine.checked": RoutineChecked;
  "workshop.changed": WorkshopChange;
  "workshop.raising": WorkshopRaise;
  "models.changed": ModelsChanged;
  "jobs.changed": Readonly<Record<never, never>>;
  "mesh.listener": MeshListenerChange;
  "mesh.pairing": MeshPairingChange;
  "mesh.pair": MeshPairChange;
  "mesh.grant": MeshGrantChange;
  "mesh.revocation": MeshRevocationChange;
  "mesh.walked": MeshWalk;
  "mesh.peers": MeshPeersChange;
  "show.proposed": ShowProposed;
  "show.changed": ShowChanged;
  "show.settled": ShowSettled;
  "show.arranged": ShowArranged;
  "show.ready": ShowReady;
  "notifications.notice": NoticeArrival;
  "notifications.quiet": QuietChanged;
  "notifications.digest": DigestChanged;
  "notifications.settings": NotificationSettingsChanged;
}

export interface WorkspaceChanged {
  paths: string[];
  truncated: boolean;
}

export interface InboxTally {
  count: number;
  staged: number;
  airlock: number;
  proposals: number;
  contradictions: number;
}

export type TreeChangeReason = "fork" | "label" | "leaf";

export interface TreeChange {
  reason: TreeChangeReason;
  entryId: string | null;
  forkedTo?: string;
}

export interface ChangesUpdate {
  paths: readonly string[];
  turn?: number;
}

export interface SessionRemoval {
  sessionId: string;
}

export type SettlePhase = "after-turn" | "between-tool-batches" | "requested";

export interface SessionSettlement {
  phase: SettlePhase;
  flushed: number;
  compacted: CompactionEntry | null;
  notices: readonly string[];
}

export type EventPayloads = EnginePayloads & ServerPayloads;

export type BusEnvelope<T extends EventType = EventType> = {
  [K in T]: {
    id: number;
    ts: string;
    sessionId: string;
    type: K;
    payload: EventPayloads[K] & Replayable;
  };
}[T];

export function isServerEvent(envelope: BusEnvelope): envelope is BusEnvelope<ServerEventType> {
  return (serverEventTypes as readonly string[]).includes(envelope.type);
}

export interface Replayable {
  replay?: boolean;
}

export interface EnginePayloads {
  "turn.started": { userText: string; entryId?: string; origin?: PromptOrigin };
  "turn.delta": { delta: TurnDelta };
  "turn.completed": { message: Message; usage: Usage; delivery?: string | null };
  // Since contract 1.49, `madeWay`: the turn ended only to make way for words sent into the
  // work, and for no other reason (not a stop, not a failure, not a shutdown).
  "turn.interrupted": { message: Message; madeWay?: true };
  "turn.waiting": TurnWaiting;
  "turn.resumed": TurnResumed;
  "queue.changed": { queued: QueuedPrompt[] };
  "tool.started": { call: ToolCallPart };
  "tool.output": { chunk: string; callId?: string };
  "tool.finished": {
    callId: string;
    output: string;
    isError: boolean;
    spill?: SpillReference;
    exitCode?: number;
    fact?: ToolFact;
  };
  "gate.ask": { ask: PermissionAsk };
  "gate.permission": { decision: PermissionDecision };
  "gate.preset": { from: string; to: string };
  "session.mode": { mode: string };
  "context.injected": { injection: ContextInjection };
  "memory.decided": { decision: MemoryDecision };
  "model.fallback": ModelFallback;
  "child.started": ChildStarted;
  "child.finished": ChildFinished;
  "diagnostics.published": { path: string; count: number };
  "shell.reset": Record<never, never>;
  "extension.notice": ExtensionNotice;
  "engine.error": { error: { name: string; message: string } };
}

export type ExtensionNoticeLevel = "info" | "warn" | "error";

export interface ExtensionNotice {
  extension: string;
  level: ExtensionNoticeLevel;
  message: string;
  detail?: unknown;
}

export type WaitReason = "rate-limited" | "overloaded" | "unreachable";

export interface TurnWaiting {
  reason: WaitReason;
  until: string;
  attempt: number;
}

export interface TurnResumed {
  attempt: number;
}

export type TurnDelta =
  | { type: "text"; text: string }
  | { type: "visible-thinking"; text: string }
  | { type: "redacted-thinking"; part: RedactedThinkingPart }
  | { type: "tool-call"; call: ToolCallPart }
  | { type: "progress"; text: string }
  | DoneDelta;

export interface DoneDelta {
  type: "done";
  usage: Usage;
  responseId?: string;
  cacheMiss?: CacheMiss;
}

export interface RedactedThinkingPart {
  type: "redacted-thinking";
  data: string;
  owner?: { provider: string; model: string };
}

export interface ToolCallPart {
  type: "tool-call";
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface Message {
  role: "user" | "assistant" | "tool";
  parts: readonly MessagePart[];
}

export type MessagePart =
  | { type: "text"; text: string }
  | { type: "visible-thinking"; text: string }
  | { type: "redacted-thinking"; [key: string]: unknown }
  | { type: "tool-call"; callId: string; name: string; arguments: Record<string, unknown> }
  | {
      type: "tool-result";
      callId: string;
      output: string;
      isError: boolean;
      spill?: SpillReference;
      exitCode?: number;
      fact?: ToolFact;
    };

export type ToolFact = TemperamentFact;

export interface TemperamentFact {
  kind: "temperament";
  manner: string;
  favourite: string;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
  costUsd?: number;
  /**
   * `plan`: covered by a plan the keeper already pays for, so it has no price of its own.
   * `unknown`: its program did not say how it is paid (since contract 1.48). Left out otherwise.
   */
  billed?: "plan" | "unknown";
}

export interface QueuedPrompt {
  id: string;
  text: string;
  behavior: SendBehavior;
  origin?: PromptOrigin;
}

export interface SpillReference {
  id: string;
  bytes: number;
  elidedFrom: number;
  elidedTo: number;
}

export type PermissionGate =
  | "policy"
  | "default"
  | "user"
  | "headless"
  | "trusted"
  | "quiet"
  | "outside";

export interface PermissionDecision {
  tool: string;
  callId: string;
  verdict: "granted" | "denied";
  gate: PermissionGate;
  scope?: AskScope;
  asked?: boolean;
  reason?: DenyReason;
  note?: string;
  answers?: QuestionAnswers;
}

export interface PermissionAsk {
  tool: string;
  callId: string;
  arguments: unknown;
  rule: "policy" | "default" | "trusted" | "outside";
  rules?: readonly PermissionRule[];
  preview?: ToolPreview;
  carried?: boolean | undefined;
  questions?: readonly Question[];
  reason?: string;
  choices?: readonly OfferedAnswer[];
}

export interface ToolPreview {
  path: string;
  before: string | null;
  after: string;
}

export interface ContextInjection {
  source:
    | "memory-bootstrap"
    | "memory-recall"
    | "memory-action"
    | "skill"
    | "project-instructions"
    | "repo-map"
    | "subagent"
    | "creature";
  id?: string;
  scope?: string;
}
