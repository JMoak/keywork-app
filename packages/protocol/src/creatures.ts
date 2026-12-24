import type { ConversationModel, ModelClass } from "./models.ts";
import type { DenyReason } from "./permissions.ts";
import type { QuestionAnswers } from "./questions.ts";
import type { WorkshopSubstrate } from "./workshops.ts";

export type CreatureChange =
  | "created"
  | "updated"
  | "paused"
  | "resumed"
  | "removed"
  | "conversation"
  | "threads";

export interface CreatureChanged {
  slug: string;
  change: CreatureChange;
}

export interface CreatureTalking {
  slug: string;
  talking: ConversationModel;
}

export interface CreatureHandoff {
  from: string;
  to: string;
  count: number;
  lastAt: string;
}

export type CreatureHandoffChangeKind = "counted" | "dropped";

export interface CreatureHandoffChange {
  change: CreatureHandoffChangeKind;
  handoff: CreatureHandoff;
}

export interface CreatureHandoffs {
  handoffs: CreatureHandoff[];
}

export interface CreatureWorksite {
  creature: string;
  directory: string;
  root: string;
  project: string | null;
  conversations: number;
  since: string;
  latest: string;
  active: boolean;
}

export type CreatureWorksiteChangeKind = "changed" | "dropped";

export interface CreatureWorksiteChange {
  change: CreatureWorksiteChangeKind;
  worksite: CreatureWorksite;
}

export interface CreatureWorksites {
  worksites: CreatureWorksite[];
}

export interface ExternalOrigin {
  kind: "external";
  client: string;
}

export interface CreatureOrigin {
  kind: "creature";
  creature: string;
  thread: string;
}

export interface KeeperOrigin {
  kind: "keeper";
}

export interface AnswerOrigin {
  kind: "answer";
  callId: string;
  tool: string;
  verdict: "granted" | "denied";
  reason?: DenyReason;
  note?: string;
  answers?: QuestionAnswers;
}

export interface ReachOrigin {
  kind: "reach";
  host: string;
  sends: boolean;
}

/** An agent program went on by itself: something it had left running was done. */
export interface ProgramOrigin {
  kind: "program";
  agent: string;
}

export type PromptOrigin =
  | ExternalOrigin
  | CreatureOrigin
  | KeeperOrigin
  | AnswerOrigin
  | ReachOrigin
  | ProgramOrigin;

export interface MessageOrigin extends CreatureOrigin {
  node: string;
  machine: string;
}

export type InboundPolicy = "nobody" | "paired" | { named: readonly string[] };

export type CreatureThreadKind = "conversation" | "thread" | "routine" | "child";

export interface ModelCandidate {
  provider: string;
  model: string;
}

export type ModelPolicySlot = "inherit" | ModelCandidate;

export type ModelPolicy = Record<ModelClass, ModelPolicySlot>;

export const temperaments = ["calm", "brisk", "eager", "playful", "decisive", "tentative"] as const;

export type Temperament = (typeof temperaments)[number];

export interface CreatureSummary {
  slug: string;
  name: string;
  sigil: string;
  created: string;
  skin: string;
  seed: number;
  workshop: string;
  // Since contract 1.42: the kind of the workshop it names, `null` when that workshop is gone.
  substrate?: WorkshopSubstrate | null | undefined;
  models: ModelPolicy;
  conversation: string | null;
  threads: number;
  paused?: string | null | undefined;
  inbound?: InboundPolicy | undefined;
  temperament?: Temperament | undefined;
  // Since contract 1.41: `temperament` is its favourite, `range` its three and `manner` the one it is in now.
  range?: readonly Temperament[] | undefined;
  manner?: Temperament | undefined;
}

export type CreatureThreadState = "working" | "waiting" | "back" | "blocked" | "paused";

export interface CreatureThread {
  id: string;
  kind: Exclude<CreatureThreadKind, "conversation" | "child">;
  title: string;
  state: CreatureThreadState;
  children: number;
  lastActivityAt: string;
}

export interface RoutineRunAhead {
  routineId: string;
  at: string;
}

export interface DayUsage {
  date: string;
  sessions: number;
  costNanos: number | null;
}

export interface CreatureDetail extends Omit<CreatureSummary, "conversation" | "threads"> {
  introduction: string;
  conversation: string;
  threads: readonly CreatureThread[];
  nextRun: RoutineRunAhead | null;
  usage: DayUsage;
  routines: string;
  // Since contract 1.41: what its conversation talks on from its next turn.
  talking?: ConversationModel | undefined;
}

export interface CreatureDraft {
  name: string;
  skin?: string | undefined;
  workshop?: string | undefined;
  substrate?: WorkshopSubstrate | undefined;
  models?: Partial<ModelPolicy> | undefined;
  temperament?: Temperament | undefined;
}

export interface CreaturePatch {
  name?: string | undefined;
  body?: { skin?: string | undefined; seed?: number | undefined } | undefined;
  models?: Partial<ModelPolicy> | undefined;
  cloudFallback?: boolean | undefined;
  inbound?: InboundPolicy | undefined;
  temperament?: Temperament | undefined;
}

export interface CreaturePause {
  slug: string;
  paused: boolean;
  since: string | null;
  chores: readonly string[];
}

export interface CreatureReportClass {
  ruleClass: string;
  model?: string | undefined;
  rows: number;
  labelled: number;
  answered: number;
  agreement?: number | undefined;
  brier?: number | undefined;
  wouldAct: number;
  wrongActs: number;
  oneWayDoor: boolean;
  grade: { readonly kind: string; readonly [detail: string]: unknown };
  gradeWord: string;
  gradeText: string;
}

export type CalibrationState =
  | "fitting"
  | "no-bar"
  | "collecting"
  | "awaiting-labels"
  | "accepted"
  | "rejected";

export interface BlindReview {
  drawn: number;
  answered: number;
  agreedWithGate: number;
  agreedWithMoment: number;
  deniedAtBar: number;
}

export interface ModelCalibration {
  model: string;
  ruleClass: string;
  state: CalibrationState;
  labelled: number;
  fitRows: number;
  heldOutRows: number;
  bar?: number | undefined;
  fitActs?: number | undefined;
  acts: number;
  sampleSize: number;
  agreement?: number | undefined;
  interval?: { readonly lower: number; readonly upper: number } | undefined;
  errors?: number | undefined;
  lowerBound?: number | undefined;
  review: BlindReview;
}

export interface Promotion {
  ruleClass: string;
  model: string;
  evidenceVersion: string;
  bar: number;
  creature?: string | undefined;
  sampleSize: number;
  errors: number;
  lowerBound: number;
  by: "keeper";
  at: string;
}

export interface Demotion {
  ruleClass: string;
  creature?: string | undefined;
  by: "keeper" | "overturn" | "audits";
  reason: string;
  at: string;
}

export type PromotionRefusal =
  | "one-way-door"
  | "every-class"
  | "promoted"
  | "unanswered"
  | "uncalibrated"
  | "blind-review";

export type PromoteOutcome =
  | { promoted: true; promotion: Promotion; sentence: string }
  | {
      promoted: false;
      refusal: PromotionRefusal;
      sentence: string;
      calibration?: ModelCalibration | undefined;
    };

export type DemoteOutcome =
  | { demoted: true; demotion: Demotion; promotions: readonly Promotion[]; sentence: string }
  | { demoted: false; sentence: string };

export type OverturnOutcome =
  | { overturned: true; recordId: string; ruleClass: string; demoted: readonly Promotion[] }
  | { overturned: false; reason: "not-decided-for-you" | "already-overturned" };

export interface CreatureReport {
  creature: string;
  gateId: string;
  mode: "shadow" | "enforce";
  enforced: boolean;
  ledgerPath: string;
  evidenceVersion?: string | undefined;
  rows: number;
  earlierRows: number;
  classes: readonly CreatureReportClass[];
  gate?: CreatureReportClass | undefined;
  auditRate?: number | undefined;
  calibration?: readonly ModelCalibration[] | undefined;
  promotions?: readonly Promotion[] | undefined;
  pendingReviews?: number | undefined;
}

export interface CreatureRemoval {
  slug: string;
  goes: {
    definition: string;
    conversation: string | null;
    threads: readonly string[];
    notes: number;
    routines: number;
    workshop: string | null;
  };
  stays: {
    workspace: string;
    workshop: string | null;
  };
}

export interface CreatureRemovalChoice {
  confirmed?: boolean | undefined;
  keepWorkshop?: boolean | undefined;
}

export type CreatureRemovalOutcome =
  | { removed: true; removal: CreatureRemoval }
  | { removed: false; removal: CreatureRemoval };

export const creatureDraftBody = [
  "name",
  "skin",
  "workshop",
  "substrate",
  "models",
  "temperament",
] as const;

export const creaturePatchBody = [
  "name",
  "body",
  "body.skin",
  "body.seed",
  "models",
  "cloudFallback",
  "inbound",
  "temperament",
] as const;

export const creatureMoveBody = ["substrate", "keepOld"] as const;

export interface CreatureMove {
  substrate: WorkshopSubstrate;
  keepOld?: boolean | undefined;
}

export const ruleClassBody = ["ruleClass"] as const;
export const recordIdBody = ["recordId"] as const;
export const creatureMannerBody = ["manner"] as const;

export const creatureRoutes = [
  { method: "GET", path: "/creatures", operationId: "listCreatures" },
  { method: "POST", path: "/creatures", operationId: "createCreature" },
  { method: "GET", path: "/creatures/{slug}", operationId: "readCreature" },
  { method: "PATCH", path: "/creatures/{slug}", operationId: "updateCreature" },
  { method: "PUT", path: "/creatures/{slug}/manner", operationId: "takeCreatureManner" },
  { method: "PUT", path: "/creatures/{slug}/workshop", operationId: "moveCreatureWorkshop" },
  { method: "GET", path: "/creatures/{slug}/report", operationId: "readCreatureReport" },
  { method: "POST", path: "/creatures/{slug}/promote", operationId: "promoteCreatureClass" },
  { method: "POST", path: "/creatures/{slug}/demote", operationId: "demoteCreatureClass" },
  { method: "POST", path: "/creatures/{slug}/overturn", operationId: "overturnCreatureDecision" },
  { method: "POST", path: "/creatures/{slug}/pause", operationId: "pauseCreature" },
  { method: "POST", path: "/creatures/{slug}/resume", operationId: "resumeCreature" },
  { method: "DELETE", path: "/creatures/{slug}", operationId: "removeCreature" },
  { method: "GET", path: "/creature-handoffs", operationId: "listCreatureHandoffs" },
  { method: "GET", path: "/creature-worksites", operationId: "listCreatureWorksites" },
  { method: "POST", path: "/creatures/{slug}/mcp", operationId: "serveCreatureMcp" },
  {
    method: "POST",
    path: "/creatures/{slug}/mcp/arrivals",
    operationId: "takeCreatureMcpArrival",
  },
] as const;
