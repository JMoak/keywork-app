import type { FeedItem, SteadPlace } from "@keywork-app/protocol";
import { needsHim } from "../feed/order.ts";

// What the view of the town in the panel is centred on: a creature, where it stands, or one of
// the town's places.
export type TownFocus =
  | { readonly kind: "creature"; readonly creature: string }
  | { readonly kind: "place"; readonly place: SteadPlace };

export interface FocusFacts {
  readonly items: readonly FeedItem[];
  readonly chosen: string | undefined;
  hasBuilding(creature: string, directory: string): boolean;
}

// What matters most in the town: the creature or building whose item needs him, the newest need
// first; else the one whose item changed last; else the creature he last chose. An item about
// work in a project whose building stands in the town is that building; any other item is its
// creature.
export function focusOf(facts: FocusFacts): TownFocus | undefined {
  const aboutACreature = facts.items.filter((item) => item.creature !== null);
  const item = newestChange(aboutACreature.filter(needsHim)) ?? newestChange(aboutACreature);
  if (item !== undefined && item.creature !== null) return focusOfItem(item, item.creature, facts);
  return facts.chosen === undefined ? undefined : { kind: "creature", creature: facts.chosen };
}

export function sameFocus(one: TownFocus | undefined, other: TownFocus | undefined): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

function focusOfItem(item: FeedItem, creature: string, facts: FocusFacts): TownFocus {
  const directory = item.directory;
  if (item.project !== null && directory !== null && facts.hasBuilding(creature, directory))
    return { kind: "place", place: { kind: "project", creature, directory } };
  return { kind: "creature", creature };
}

function newestChange(items: readonly FeedItem[]): FeedItem | undefined {
  return items.reduce<FeedItem | undefined>(
    (newest, item) => (newest === undefined || item.stateAt > newest.stateAt ? item : newest),
    undefined,
  );
}
