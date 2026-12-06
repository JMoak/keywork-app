import type { NotificationTier } from "./routines.ts";
import type { Setting, SettingKind } from "./show.ts";

// Since contract 1.44: one item for each piece of work of every creature, added once and changed
// in place, and one for each thing that has no session.

export const feedStates = [
  "working",
  "needs-you",
  "delivered",
  "replied",
  "stopped",
  "earned",
] as const;

export type FeedState = (typeof feedStates)[number];

export type FeedSettledState = Exclude<FeedState, "working" | "needs-you">;

export interface FeedHonour {
  readonly holder: string | null;
  readonly kind: string;
  readonly tier: number;
  readonly with: string | null;
}

export type FeedAbout =
  | { readonly kind: "conversation"; readonly turn: string | null }
  | { readonly kind: "thread" }
  | { readonly kind: "chore"; readonly routineId: string; readonly runId: string | null }
  | { readonly kind: "upkeep"; readonly questionId: string; readonly promise: string }
  | { readonly kind: "memory" }
  | { readonly kind: "honour"; readonly honour: FeedHonour };

export type FeedAboutKind = FeedAbout["kind"];

export interface FeedChoice {
  readonly id: string;
  readonly label: string;
}

// What would answer an item that needs the keeper, answered where it was asked: an ask with
// `POST /asks/{callId}` (on the project's server when the item has a `project`), a question with
// `POST /creatures/{slug}/questions/{id}`.
export type FeedNeeds =
  | { readonly kind: "ask"; readonly callId: string; readonly tool: string }
  | { readonly kind: "grants"; readonly routineId: string }
  | { readonly kind: "run"; readonly routineId: string; readonly runId: string }
  | { readonly kind: "invalid"; readonly routineId: string }
  | {
      readonly kind: "question";
      readonly questionId: string;
      readonly choices: readonly FeedChoice[];
    }
  | { readonly kind: "review"; readonly pending: number };

export type FeedNeedsKind = FeedNeeds["kind"];

export type FeedLineBy = "creature" | "engine";

// A line that replaces another within two minutes keeps the earlier `since`, so its arrival is
// played only when `at === since`.
export interface FeedLine {
  readonly text: string;
  readonly by: FeedLineBy;
  readonly at: string;
  readonly since: string;
}

export interface FeedFile {
  readonly path: string;
  readonly added: number;
  readonly deleted: number;
}

export const thingStandings = ["out", "ready", "planned"] as const;

export type ThingStanding = (typeof thingStandings)[number];

// A thing of a set: a setting out or kept ready, or one the engine plans and makes only at the
// keeper's press (`setting` null until then).
export interface FeedThing {
  readonly setting: string | null;
  readonly standing: ThingStanding;
  readonly kind: SettingKind;
  readonly ref: string;
  readonly title: string | null;
}

export interface FeedSet {
  readonly by: FeedLineBy;
  readonly out: boolean;
  readonly things: readonly FeedThing[];
}

export interface FeedItem {
  readonly id: string;
  readonly seq: number;
  readonly creature: string | null;
  readonly about: FeedAbout;
  readonly title: string;
  readonly state: FeedState;
  readonly line: FeedLine | null;
  readonly needs: FeedNeeds | null;
  readonly tier: NotificationTier;
  readonly held: boolean;
  readonly stale: boolean;
  readonly session: string | null;
  readonly project: string | null;
  readonly directory: string | null;
  readonly delivery: string | null;
  readonly files: readonly FeedFile[];
  readonly set: FeedSet | null;
  readonly at: string;
  // Moves only when the state changes: an item moves and rings only when this moves.
  readonly stateAt: string;
  readonly changedAt: string;
  readonly settledAt: string | null;
  readonly seenAt: string | null;
  readonly openedAt: string | null;
  readonly quietedAt: string | null;
  // An item put away is history whatever its state; a later change of state brings it back.
  readonly putAwayAt: string | null;
  // The engine put it away by age (twenty minutes after it was seen, or beyond the hundred settled
  // items kept), so it leaves quietly; false for every other put-away.
  readonly aged: boolean;
}

export const feedChangeKinds = ["added", "changed", "put-away", "folded", "dropped"] as const;

export type FeedChangeKind = (typeof feedChangeKinds)[number];

export interface FeedChange {
  readonly change: FeedChangeKind;
  readonly item: FeedItem;
}

export interface FeedPage {
  readonly items: readonly FeedItem[];
  readonly gone: readonly string[];
  readonly folded: Readonly<Record<string, number>>;
  readonly seq: number;
  readonly more: boolean;
}

export interface FeedItemAnswer {
  readonly item: FeedItem;
}

export interface FeedSetOut {
  readonly item: FeedItem;
  readonly settings: readonly Setting[];
}

export interface FeedRefusal {
  readonly refused: "conflict";
  readonly error: string;
}

export const feedLineLength = 140;

export const feedListsAtMost = 500;

// How many items left the feed the server remembers for a cursor; a page that names this many
// may have forgotten older ones.
export const feedRemembersGone = 200;

export const feedRoutes = [
  { method: "GET", path: "/feed", operationId: "listFeed" },
  { method: "POST", path: "/feed/{id}/seen", operationId: "seeFeedItem" },
  { method: "POST", path: "/feed/{id}/put-away", operationId: "putAwayFeedItem" },
  { method: "POST", path: "/feed/{id}/quiet", operationId: "quietFeedItem" },
  { method: "DELETE", path: "/feed/{id}/quiet", operationId: "unquietFeedItem" },
  { method: "POST", path: "/feed/{id}/set-out", operationId: "setOutFeedItem" },
  { method: "POST", path: "/feed/{id}/take-in", operationId: "takeInFeedItem" },
] as const;
