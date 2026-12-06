import type { TeamSnapshot } from "./port.ts";

export interface RestFacts {
  // The feed drives this companion's bubble: the companion of the stead, which stands as the
  // creature alone.
  readonly fed: boolean;
  // He points at the companion or has the keyboard in it.
  readonly askedFor: boolean;
  readonly team: TeamSnapshot | undefined;
  readonly current: string | undefined;
}

export interface AtRest {
  readonly team: TeamSnapshot | undefined;
  readonly egg: boolean;
  readonly badge: boolean;
}

// What stands beside the creature. Where the feed drives the bubble, nothing does at rest: the
// team comes when he points at the companion or takes the keyboard there, and leaves when he
// moves on. The one exception is another creature that needs him, which then stands beside it
// alone. The count on the creature is gone there: the bubble holds what needs him. Without the
// feed the companion stands as it always has.
export function shownAtRest(facts: RestFacts): AtRest {
  if (!facts.fed) return { team: facts.team, egg: true, badge: true };
  if (facts.askedFor) return { team: facts.team, egg: true, badge: false };
  return { team: whoIsAskedFor(facts.team, facts.current), egg: false, badge: false };
}

export function whoIsAskedFor(
  team: TeamSnapshot | undefined,
  current: string | undefined,
): TeamSnapshot | undefined {
  const waiting = team?.members.filter((member) => member.first && member.slug !== current) ?? [];
  return team === undefined || waiting.length === 0 ? undefined : { ...team, members: waiting };
}
