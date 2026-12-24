/** The agent programs a node's keeper already has, and what each says is left of the plan behind it. */
export type OutsideStanding = "ready" | "missing" | "signed-out" | "unknown";

export interface OutsideModel {
  id: string;
  label: string;
  note?: string;
  efforts: readonly string[];
  startingEffort?: string;
  starting?: boolean;
}

/** One of the program's own ways of deciding what it may do and what it asks about. */
export interface OutsideMode {
  id: string;
  label: string;
  note?: string;
  /** The keeper's own settings in that program. */
  starting?: boolean;
}

export interface PlanWindow {
  id: string;
  label: string;
  usedPercent: number;
  resetsAt?: string;
  /** The one model this limit is for; absent when it covers all of them. */
  model?: string;
}

export interface PlanReading {
  label?: string;
  windows: readonly PlanWindow[];
  readAt: string;
}

export interface OutsideAgentReport {
  id: string;
  label: string;
  program: string;
  version?: string;
  standing: OutsideStanding;
  detail?: string;
  models: readonly OutsideModel[];
  modes?: readonly OutsideMode[];
  plan?: PlanReading;
}
