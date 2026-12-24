import type { ChangesSummary, WaitingAsks } from "./sessions.ts";

export type JobKind = "conversation" | "thread" | "routine" | "session";

/** One conversation anywhere in a home, whichever server holds it. */
export interface Job {
  /** Its session id on the server that holds it: the project's own, or this one when `project` is null. */
  session: string;
  project: string | null;
  creature: string | null;
  kind: JobKind;
  title: string;
  createdAt: string;
  lastActivityAt: string;
  working: boolean;
  waiting: WaitingAsks;
  directory: string;
  branch?: string;
  model?: { provider: string; model: string };
  effort?: string;
  /** Absent when he chose none: the program then follows his own settings for it. */
  mode?: string;
  changes?: ChangesSummary;
}

export interface JobProject {
  project: string;
  name: string;
  root: string;
  branch?: string;
  /** False while its server does not answer: its jobs are then as last read, and none is working. */
  answering: boolean;
  readAt: string | null;
}

export interface JobsReport {
  jobs: readonly Job[];
  projects: readonly JobProject[];
}

export const jobRoutes = [{ method: "GET", path: "/jobs", operationId: "listJobs" }] as const;
