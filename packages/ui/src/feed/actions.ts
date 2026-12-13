import { type Accessor, createSignal } from "solid-js";
import type { AppAction } from "../keys/actions.ts";
import { isElement, isPageBody } from "../surfaces/runtime/realm.ts";
import { focusedWindow } from "../surfaces/runtime/windows.ts";

export const feedFocusActionId = "feed.focus";
export const feedNeedsActionId = "feed.needs";

export const feedFocusAction: AppAction = {
  chords: "f6",
  help: "the feed: j k walk, enter opens or takes in, the item's own keys answer it, q quiets, x puts away, u undoes, esc returns",
  command: {
    name: "feed",
    aliases: ["activity", "activity-feed"],
    label: "the feed",
    description: "put the keyboard in the feed of what your creatures are doing; again returns",
  },
  invoke: (target) => target.focusFeed(),
};

export const feedNeedsAction: AppAction = {
  chords: "shift+f6",
  help: "the newest thing on the feed that needs you; again steps back to older ones",
  command: {
    name: "feed-needs-you",
    aliases: ["review-requests", "feed-requests"],
    label: "what needs you on the feed",
    description:
      "go to the newest item on the feed that needs you and answer it there; again steps back through older ones",
  },
  invoke: (target) => target.goToNeedingOnFeed(),
};

// Where the keyboard is in the feed. Entering remembers what held it, and leaving gives it back.
export interface FeedKeys {
  readonly active: Accessor<boolean>;
  readonly at: Accessor<string | undefined>;
  enter(at?: string): void;
  leave(): void;
  leftFor(next: EventTarget | null): void;
}

export function createFeedKeys(returnHome: () => void = () => undefined): FeedKeys {
  const [active, setActive] = createSignal(false);
  const [at, setAt] = createSignal<string | undefined>(undefined, { equals: false });
  let returnTo: HTMLElement | undefined;
  const leave = (): void => {
    if (!active()) return;
    setActive(false);
    const back = returnTo;
    returnTo = undefined;
    if (back?.isConnected) back.focus({ preventScroll: true });
    else returnHome();
  };
  return {
    active,
    at,
    enter: (where) => {
      if (!active()) returnTo = whatHoldsTheKeyboard();
      setAt(where);
      setActive(true);
    },
    leave,
    leftFor: (next) => {
      if (!isElement(next)) return leave();
      returnTo = undefined;
      setActive(false);
    },
  };
}

function whatHoldsTheKeyboard(): HTMLElement | undefined {
  const holder = focusedWindow().document.activeElement;
  return isElement(holder) && !isPageBody(holder) ? (holder as HTMLElement) : undefined;
}
