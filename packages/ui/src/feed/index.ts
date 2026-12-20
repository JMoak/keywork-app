import type { Accessor } from "solid-js";
import type { PausesPort, SteadStands } from "../host/port.ts";
import type { FeedActs } from "./acts.ts";
import type { ReadAsks } from "./commands.ts";
import { createFeedView, type FeedView } from "./entering.ts";
import type { FeedPicks } from "./picks.ts";
import type { FeedStore } from "./store.ts";

export {
  type FeedActed,
  type FeedActs,
  type FeedAnswer,
  feedWords,
  type UndoOffer,
} from "./acts.ts";
export type { Entered, EnteredWhy, FeedView } from "./entering.ts";
export { feedOrder, needsHim, onTheFeed, openable, thingsOut } from "./order.ts";
export {
  type EnteringPace,
  enteringPaces,
  type FeedPicks,
  feedPicks,
  feedTimes,
  type SecondPress,
  secondPresses,
} from "./picks.ts";
export type { FeedStanding, FeedStore, LookingAt } from "./store.ts";

// The feed as a surface reaches it: the store to read, the acts to call, the picks in force, and
// a view of its own for each surface, which follows the rule for when a thing may enter.
export interface FeedItems {
  readonly store: FeedStore;
  readonly acts: FeedActs;
  readonly picks: Accessor<FeedPicks>;
  readonly readAsks: ReadAsks;
  view(): FeedView;
}

export interface FeedItemsSeams {
  readonly store: FeedStore;
  readonly acts: FeedActs;
  readonly picks: Accessor<FeedPicks>;
  readonly readAsks?: ReadAsks;
  readonly stands: Accessor<SteadStands>;
  readonly pauses?: PausesPort | undefined;
}

export function feedItemsOf(seams: FeedItemsSeams): FeedItems {
  const { store, acts, picks } = seams;
  return {
    store,
    acts,
    picks,
    readAsks: seams.readAsks ?? (async () => []),
    view: () =>
      createFeedView({
        store,
        pace: () => picks().pace,
        stands: seams.stands,
        pauses: seams.pauses,
      }),
  };
}
