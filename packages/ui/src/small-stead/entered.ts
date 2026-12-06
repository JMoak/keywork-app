import type { FeedItem } from "@keywork-app/protocol";
import { type Accessor, createEffect, createSignal, on, onCleanup } from "solid-js";
import type { FeedView } from "../feed/index.ts";

// The feed's items as one surface shows them, each from the moment it entered there by the rule
// for when a thing may enter, and when its present state did: by this machine's clock for what
// entered while the surface stood, by the engine's word for what was there at the first read.
export interface EnteredWork {
  readonly items: Accessor<readonly FeedItem[]>;
  since(item: FeedItem): number;
}

const timesKept = 200;

export function enteredWork(view: Accessor<FeedView | undefined>): EnteredWork {
  const [times, setTimes] = createSignal<ReadonlyMap<string, number>>(new Map());
  createEffect(
    on(view, (shown) => {
      if (shown === undefined) return;
      onCleanup(
        shown.onEnter((entered) => {
          const at = Date.now();
          const fresh = entered.filter(({ why }) => why !== "line");
          if (fresh.length === 0) return;
          setTimes((was) => {
            const next = new Map(was);
            for (const { item } of fresh) next.set(stateKeyOf(item), at);
            return new Map([...next].slice(-timesKept));
          });
        }),
      );
    }),
  );
  return {
    items: () => view()?.items() ?? [],
    since: (item) => times().get(stateKeyOf(item)) ?? Date.parse(item.stateAt),
  };
}

function stateKeyOf(item: FeedItem): string {
  return `${item.id}\n${item.stateAt}`;
}
