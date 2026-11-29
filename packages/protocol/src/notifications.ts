import type { NotificationTier, RoutineNeedKind } from "./routines.ts";

export interface QuietHours {
  on: boolean;
  start: string;
  end: string;
}

export interface NotificationSettings {
  quietHours: QuietHours;
  doNotDisturb: boolean;
  tz: string | null;
}

export interface NotificationSettingsChange {
  quietHours?: Partial<QuietHours> | undefined;
  doNotDisturb?: boolean | undefined;
  tz?: string | null | undefined;
}

export const quietReasons = ["quiet-hours", "do-not-disturb"] as const;

export type QuietReason = (typeof quietReasons)[number];

export interface Quiet {
  reason: QuietReason;
  since: string;
  until: string | null;
}

export type NoticeAbout =
  | { kind: "ask"; callId: string; tool: string }
  | { kind: "chore"; routineId: string; need: RoutineNeedKind; runId: string | null }
  | { kind: "run"; routineId: string; runId: string }
  | { kind: "inbox"; pending: number }
  | { kind: "question"; questionId: string; promise: string };

export interface Notice {
  id: string;
  tier: NotificationTier;
  held: boolean;
  creature: string | null;
  session: string | null;
  title: string;
  at: string;
  about: NoticeAbout;
}

export type DigestReason = "quiet-ended" | "arrived";

export interface Digest {
  id: string;
  at: string;
  reason: DigestReason;
  notices: Notice[];
  folded: number;
  seenAt: string | null;
}

export interface NotificationState {
  settings: NotificationSettings;
  quiet: Quiet | null;
  held: Notice[];
  digest: Digest | null;
}

export type QuietChange = "began" | "changed" | "ended";

export interface NoticeArrival {
  notice: Notice;
}

export interface QuietChanged {
  change: QuietChange;
  quiet: Quiet | null;
}

export type DigestChange = "ready" | "seen";

export interface DigestChanged {
  change: DigestChange;
  digest: Digest;
}

export interface NotificationSettingsChanged {
  settings: NotificationSettings;
}

export interface DigestPutAway {
  digest: Digest;
}

export const notificationSettingsBody = [
  "quietHours",
  "quietHours.on",
  "quietHours.start",
  "quietHours.end",
  "doNotDisturb",
  "tz",
] as const;

export const notificationRoutes = [
  { method: "GET", path: "/notifications", operationId: "readNotifications" },
  { method: "PATCH", path: "/notifications", operationId: "changeNotifications" },
  { method: "POST", path: "/notifications/digests/{id}/seen", operationId: "putDigestAway" },
] as const;
