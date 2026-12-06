import type { TeamSnapshot } from "./port.ts";

export interface RestFacts {
  // The feed drives this companion's bubble: the companion of the stead, which stands as the
  // creature alone.
  readonly fed: boolean;
  // He points at the companion or has the keyboard in it.
  readonly askedFor: boolean;
  readonly team: TeamSnapshot | undefined;
}

export interface AtRest {
  readonly team: TeamSnapshot | undefined;
  readonly egg: boolean;
  readonly badge: boolean;
}

// What stands beside the creature. Where the feed drives the bubble, nothing does at rest, not
// even another creature that needs him: that one takes the spot itself. The team comes when he
// points at the companion or takes the keyboard there, and leaves when he moves on. The count on
// the creature is gone there: the bubble holds what needs him. Without the feed the companion
// stands as it always has.
export function shownAtRest(facts: RestFacts): AtRest {
  if (!facts.fed) return { team: facts.team, egg: true, badge: true };
  if (facts.askedFor) return { team: facts.team, egg: true, badge: false };
  return { team: undefined, egg: false, badge: false };
}
