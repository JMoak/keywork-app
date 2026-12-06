import type { SteadStands } from "../host/port.ts";
import type { SmallSteadShowing } from "./picks.ts";

export interface StandingFacts {
  readonly showing: SmallSteadShowing;
  readonly switchedOn: boolean;
  readonly worksBehind: boolean;
  readonly stands: SteadStands;
  readonly companionInItsPlace: boolean;
  readonly turnedInto?: boolean | undefined;
}

// The small stead stands where the stead went: while the stead is behind his other work, unless he
// has switched it off or the companion floats in its place. It steps away when the stead comes in
// front; but turned out of the companion, it stands at once, wherever the stead is, until the
// stead next comes in front.
export function smallSteadStands(facts: StandingFacts): boolean {
  return (
    facts.showing === "when-behind" &&
    facts.switchedOn &&
    facts.worksBehind &&
    (facts.stands === "behind" || facts.turnedInto === true) &&
    !facts.companionInItsPlace
  );
}

export interface PanelAttention {
  readonly pointerOver: boolean;
  readonly holdsKeyboard: boolean;
  readonly needsHim: boolean;
  readonly litUntil: number;
}

// Standing on top of the app he is in, the panel is washed back so it does not pull at him. It
// comes up under his pointer or while it holds his keyboard, for a while after something on it
// changed, and for as long as something needs him.
export function dimmedAt(now: number, attention: PanelAttention): boolean {
  return (
    !attention.pointerOver &&
    !attention.holdsKeyboard &&
    !attention.needsHim &&
    now >= attention.litUntil
  );
}
