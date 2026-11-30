import type { ModelCandidate } from "./creatures.ts";

export const promiseKinds = [
  "chores-ran",
  "models-reachable",
  "workshop-healthy",
  "gates-valid",
] as const;

export type PromiseKind = (typeof promiseKinds)[number];

export type PromiseState = "kept" | "repairing" | "broken" | "unknown";

export interface PromiseEvidence {
  subject: string;
  checkedAt: string | null;
  found: string;
  ok: boolean | null;
}

export type RepairOutcome = "repairing" | "repaired" | "failed";

export interface RepairEpisode {
  subject: string;
  startedAt: string;
  tries: number;
  bound: number;
  nextAt: string | null;
  endedAt: string | null;
  outcome: RepairOutcome;
}

export interface CreaturePromise {
  kind: PromiseKind;
  state: PromiseState;
  checks: string;
  evidence: readonly PromiseEvidence[];
  repairs: readonly RepairEpisode[];
}

export type PromiseChoiceId = "retry" | "model" | "off" | "remake" | "allow" | "refuse";

export type PromiseChoice =
  | { id: "retry"; label: string }
  | { id: "model"; label: string; models: readonly ModelCandidate[] }
  | { id: "off"; label: string }
  | { id: "remake"; label: string }
  | { id: "allow"; label: string }
  | { id: "refuse"; label: string };

export interface PromiseQuestionAbout {
  chores: readonly string[];
  conversation: boolean;
  model: ModelCandidate | null;
  workshop?: string | null | undefined;
  host?: string | null | undefined;
  sends?: boolean | null | undefined;
}

export interface PromiseQuestion {
  id: string;
  creature: string;
  promise: PromiseKind;
  sentence: string;
  address: string | null;
  lastFailure: string | null;
  since: string;
  choices: readonly PromiseChoice[];
  about: PromiseQuestionAbout;
}

export interface CreaturePromises {
  creature: string;
  promises: readonly CreaturePromise[];
  questions: readonly PromiseQuestion[];
}

export interface PromiseAnswer {
  choice: PromiseChoiceId;
  model?: ModelCandidate | undefined;
}

export interface AnsweredQuestion {
  question: PromiseQuestion;
  done: string;
  promises: CreaturePromises;
}

export const promiseAnswerBody = ["choice", "model", "model.provider", "model.model"] as const;

export const promiseRoutes = [
  { method: "GET", path: "/creatures/{slug}/promises", operationId: "readCreaturePromises" },
  {
    method: "POST",
    path: "/creatures/{slug}/questions/{id}",
    operationId: "answerCreatureQuestion",
  },
] as const;
