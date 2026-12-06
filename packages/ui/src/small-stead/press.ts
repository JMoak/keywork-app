import type { FeedItem, SteadPlace } from "@keywork-app/protocol";
import type { FeedActed, FeedActs, PressedFrom } from "../feed/acts.ts";
import { openable } from "../feed/order.ts";

export interface PanelPressSeams {
  readonly acts: Pick<FeedActs, "pressLatest" | "press" | "goToNeedingHim">;
  forward(): Promise<void>;
  pressInTheStead(place: SteadPlace): void;
  say(line: string): void;
  // Where he can talk to a creature from the panel: the line that opens at it.
  talk?(creature: string): void;
}

export type PanelPressed =
  | { readonly kind: "opened" }
  | { readonly kind: "refused"; readonly said: string }
  | { readonly kind: "talking" }
  | { readonly kind: "brought-forward" };

// A press in the small stead. A creature, or a building of its, stands for its latest work and
// sets that out; a project's building stands for the latest work there; the porch goes to what
// needs him. A creature with nothing ready to open is talked to: one line opens at it. Where there
// is nothing to open at any other place, the stead comes forward and the press does there what it
// does in the town today.
export async function pressInThePanel(
  place: SteadPlace,
  from: PressedFrom,
  seams: PanelPressSeams,
): Promise<PanelPressed> {
  const acted = await opened(place, from, seams);
  if (acted === undefined && place.kind === "workshop" && seams.talk !== undefined) {
    seams.talk(place.creature);
    return { kind: "talking" };
  }
  if (acted === undefined) {
    await seams.forward();
    seams.pressInTheStead(place);
    return { kind: "brought-forward" };
  }
  if (acted.ok) return { kind: "opened" };
  seams.say(acted.said);
  return { kind: "refused", said: acted.said };
}

async function opened(
  place: SteadPlace,
  from: PressedFrom,
  { acts }: PanelPressSeams,
): Promise<FeedActed | undefined> {
  switch (place.kind) {
    case "workshop":
      return acts.pressLatest(place.creature, from);
    case "project":
      return acts.pressLatest(place.creature, from, place.directory);
    case "porch": {
      const waiting: FeedItem | undefined = acts.goToNeedingHim();
      return waiting !== undefined && openable(waiting) ? acts.press(waiting, from) : undefined;
    }
    default:
      return undefined;
  }
}
