import type { FeedItem } from "@keywork-app/protocol";
import { type Accessor, createComputed, createSignal, onCleanup, untrack } from "solid-js";

// What the spot does once nothing needs him. "stays": whoever last took it keeps it. "returns":
// it goes back to the creature he last chose.
export type OnceAnswered = "stays" | "returns";
export const onceAnswered: OnceAnswered = "stays";

export const changesHandsEveryMs = 4_000;

export interface Standing {
  // The creature he chose that the companion stays as. Only his choice at the companion moves it.
  readonly staysAs: string | undefined;
  // The creature he last chose anywhere: a figure pressed, a conversation opened, a place, the menu.
  readonly chosen: string | undefined;
  // The newest need there was when he said "this one, now": only a later need takes the spot.
  readonly passedOver: string | undefined;
  // The last creature whose need took the spot, or the one he last chose, whichever is later.
  readonly last: string | undefined;
}

// Who stands as the companion. `needing` is what needs him, newest first.
export function whoStands(
  standing: Standing,
  needing: readonly FeedItem[],
  seated: readonly string[],
  once: OnceAnswered = onceAnswered,
): string | undefined {
  const there = (slug: string | null | undefined) => seated.find((seat) => seat === slug);
  const stayedAs = there(standing.staysAs);
  if (stayedAs !== undefined) return stayedAs;
  const his = there(standing.chosen);
  const resting = once === "stays" ? (there(standing.last) ?? his) : his;
  const taking = needTaking(needing, standing.passedOver, seated)?.creature;
  return there(taking) ?? resting ?? seated[0];
}

// The item whose need takes the spot: the newest about a creature seated here that he has not
// passed over.
export function needTaking(
  needing: readonly FeedItem[],
  passedOver: string | undefined,
  seated: readonly string[],
): FeedItem | undefined {
  const newer = (item: FeedItem) => passedOver === undefined || item.stateAt > passedOver;
  return needing.find((item) => newer(item) && seated.some((seat) => seat === item.creature));
}

export interface SpotClock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface SpotSeams {
  // Who the rule names now; nobody until that can be known.
  readonly named: Accessor<string | undefined>;
  // He is with the companion: his pointer on it, the keyboard in it by his act, a drag, the talk
  // line or an answer's why.
  readonly held: Accessor<boolean>;
  readonly clock?: SpotClock;
}

export interface Spot {
  readonly standing: Accessor<string | undefined>;
  // His own act changes it at once, whatever holds it.
  takeNow(): void;
}

// The spot follows who the rule names, but never changes hands while he is with the companion,
// and at most once in `changesHandsEveryMs`. A change that waits goes to whoever the rule names
// when it may change, not through the ones between. It settles ahead of every effect, so what is
// published of one moment names one creature.
export function createSpot(seams: SpotSeams): Spot {
  const clock = seams.clock ?? wallClock;
  const [standing, setStanding] = createSignal<string>();
  let changedAt = Number.NEGATIVE_INFINITY;
  let waiting: unknown;

  const stopWaiting = (): void => {
    if (waiting !== undefined) clock.clearTimeout(waiting);
    waiting = undefined;
  };
  const handTo = (next: string | undefined): void => {
    changedAt = clock.now();
    setStanding(next);
  };
  const settle = (): void => {
    stopWaiting();
    const stood = standing();
    const next = seams.named();
    if (next === stood) return;
    if (stood === undefined || next === undefined) {
      setStanding(next);
      return;
    }
    if (seams.held()) return;
    const wait = changedAt + changesHandsEveryMs - clock.now();
    if (wait <= 0) handTo(next);
    else waiting = clock.setTimeout(settle, wait);
  };

  createComputed(settle);
  onCleanup(stopWaiting);
  return {
    standing,
    takeNow: () => {
      stopWaiting();
      const next = untrack(seams.named);
      if (next !== untrack(standing)) handTo(next);
    },
  };
}

const wallClock: SpotClock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
