import type { ArtOffset } from "@keywork-app/habitat/block";
import type { FeedState } from "@keywork-app/protocol";
import { type Accessor, createMemo } from "solid-js";
import { newestFirst } from "../feed/order.ts";
import type { EnteredWork } from "./entered.ts";

export type SmallMove = "nod" | "shake" | "breathe" | "hop";

// The small move a change of state plays where it happens: a nod for work delivered, one shake
// for work stopped, three breaths for a need, a hop for an honour.
export const moveOfState: Readonly<Record<FeedState, SmallMove | undefined>> = {
  working: undefined,
  "needs-you": "breathe",
  delivered: "nod",
  replied: undefined,
  stopped: "shake",
  earned: "hop",
};

export type FigureMoves = (now: number) => ReadonlyMap<string, ArtOffset>;

// The creatures whose newest item on the feed has just entered in a new state give its small move
// with their own figure, as the mark beside them does; an honour, which has no mark, gives its hop.
export function figureMovesOf(work: EnteredWork | undefined): Accessor<FigureMoves> {
  return createMemo(() => {
    const begun = new Map<string, { move: SmallMove; at: number }>();
    const seen = new Set<string>();
    for (const item of newestFirst(work?.items() ?? [])) {
      const creature = item.creature;
      if (creature === null || seen.has(creature)) continue;
      seen.add(creature);
      const move = moveOfState[item.state];
      if (move !== undefined && work !== undefined)
        begun.set(creature, { move, at: work.since(item) });
    }
    return (now: number) => {
      const moving = new Map<string, ArtOffset>();
      for (const [creature, { move, at }] of begun) {
        const by = figureMoveAt(move, now - at);
        if (by !== undefined) moving.set(creature, by);
      }
      return moving;
    };
  });
}

// Where the figure stands in its move, in whole art units, `since` it began; nothing once over.
export function figureMoveAt(move: SmallMove, since: number): ArtOffset | undefined {
  const { cycleMs, times } = moveTimes[move];
  if (since < 0 || since >= cycleMs * times) return undefined;
  const along = (since % cycleMs) / cycleMs;
  switch (move) {
    case "nod":
      return { x: 0, y: along < 0.24 ? Math.round(3 * Math.sin((Math.PI * along) / 0.24)) : 0 };
    case "shake":
      return { x: shakeAt(along), y: 0 };
    case "breathe":
      return { x: 0, y: -Math.round(2 * Math.sin(Math.PI * along)) };
    case "hop":
      return { x: 0, y: -Math.round(4 * Math.sin(Math.PI * along)) };
  }
}

// A creature he is talking to stands a little taller for as long as his line is open at it: one
// hop as the line opens, then a slow breath.
export function listeningAt(since: number): ArtOffset {
  const hop = figureMoveAt("hop", since);
  if (hop !== undefined) return hop;
  return { x: 0, y: -1 - Math.round(Math.sin(Math.PI * ((since % breathMs) / breathMs))) };
}

// It nods once when his words have gone to it.
export function heardAt(since: number): ArtOffset | undefined {
  return since >= moveTimes.nod.cycleMs ? undefined : figureMoveAt("nod", since);
}

const breathMs = 1_600;

const moveTimes: Readonly<Record<SmallMove, { cycleMs: number; times: number }>> = {
  nod: { cycleMs: 1_000, times: 3 },
  shake: { cycleMs: 1_500, times: 2 },
  breathe: { cycleMs: 1_200, times: 3 },
  hop: { cycleMs: 380, times: 1 },
};

function shakeAt(along: number): number {
  if (along < 0.04) return 2;
  if (along < 0.11) return -2;
  if (along < 0.19) return 1;
  return 0;
}
