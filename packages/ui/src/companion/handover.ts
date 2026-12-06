import type { Rows } from "@keywork-app/habitat";
import type { ShownPose } from "./beats.ts";
import type { CompanionSnapshot, Tier } from "./port.ts";

// The spot changing hands, as the page plays it: the one leaving steps off toward where the team
// stands, the one arriving steps in from there, each on its own walk frames, and the bubble
// comes once the arriving body has landed.
export const handover = {
  stepsOffMs: 180,
  stepsInMs: 220,
  stridesEach: 2,
  stepPx: 28,
} as const;

export type Handing = "leaving" | "arriving";

export function lastsMs(handing: Handing): number {
  return handing === "leaving" ? handover.stepsOffMs : handover.stepsInMs;
}

export function steppingPose(handing: Handing, since: number, now: number, rows: Rows): ShownPose {
  const facing = handing === "leaving" ? "left" : "right";
  const clip = facing === "left" ? "walk-left" : "walk-right";
  const strideMs = lastsMs(handing) / handover.stridesEach;
  const stride = Math.min(
    handover.stridesEach - 1,
    Math.max(0, Math.floor((now - since) / strideMs)),
  );
  return {
    clip,
    frame: stride % rows[clip].frames,
    facing,
    nextWakeAt: stride + 1 < handover.stridesEach ? since + (stride + 1) * strideMs : undefined,
  };
}

export interface PlayFacts {
  // The feed drives this companion: the one that follows need. The other is left as it is.
  readonly fed: boolean;
  readonly still: boolean;
  readonly ceiling: Tier;
}

// Reduced motion, Still and a companion nobody is looking at change the body in place.
export function playsTheChange(facts: PlayFacts): boolean {
  return facts.fed && !facts.still && facts.ceiling !== "rest" && facts.ceiling !== "hidden";
}

export function sameCreature(a: CompanionSnapshot, b: CompanionSnapshot): boolean {
  return (a.creature.slug ?? a.creature.name) === (b.creature.slug ?? b.creature.name);
}
