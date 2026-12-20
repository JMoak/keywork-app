import type { FeedItem } from "@keywork-app/protocol";
import { type Accessor, createEffect, createSignal, onCleanup } from "solid-js";
import type { PausesPort } from "../host/port.ts";
import { type Realm, windowOf } from "../surfaces/runtime/realm.ts";
import { feedLook } from "./look.ts";
import { feedTimes } from "./picks.ts";

export interface SeenSeams {
  looked(): boolean;
  itemOf(id: string): FeedItem | undefined;
  seen(item: FeedItem): void;
  now?(): number;
}

export interface SeenWatch {
  watch(id: string, element: HTMLElement): () => void;
  settle(): void;
}

export function lookingAtFeed(
  inFront: Accessor<boolean>,
  pauses?: Pick<PausesPort, "idleSeconds">,
) {
  if (!pauses) return inFront;
  const [recent, setRecent] = createSignal(false);
  createEffect(() => {
    if (!inFront()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const seconds = await pauses.idleSeconds().catch(() => Number.POSITIVE_INFINITY);
      if (stopped) return;
      setRecent(seconds < feedTimes.unattendedAfterSeconds);
      timer = setTimeout(check, feedTimes.idleAskedEveryMs);
    };
    void check();
    onCleanup(() => {
      stopped = true;
      clearTimeout(timer);
      setRecent(false);
    });
  });
  return () => inFront() && recent();
}

// An item is seen once it has stood in view for a moment while the feed was being looked at. A
// page with no way to tell what is in view counts every item it draws as in view.
export function watchWhatHeSees(seams: SeenSeams): SeenWatch {
  const now = seams.now ?? (() => Date.now());
  const watched = new Map<Element, string>();
  const inView = new Set<string>();
  const since = new Map<string, number>();
  let observing: { readonly realm: Realm; readonly observer: IntersectionObserver } | undefined;
  let waking: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => {
    clearTimeout(waking);
    observing?.observer.disconnect();
  });

  const awaited = (id: string): string | undefined => {
    const item = seams.itemOf(id);
    return item === undefined || item.seenAt !== null ? undefined : `${id} ${item.stateAt}`;
  };

  const settle = (): void => {
    clearTimeout(waking);
    const at = now();
    const looked = seams.looked();
    const waiting = new Map(
      [...inView].flatMap((id) => {
        const key = looked ? awaited(id) : undefined;
        return key === undefined ? [] : [[key, id] as const];
      }),
    );
    for (const key of [...since.keys()]) if (!waiting.has(key)) since.delete(key);
    for (const [key, id] of waiting) {
      const from = since.get(key) ?? at;
      since.set(key, from);
      const item = seams.itemOf(id);
      if (item !== undefined && at - from >= feedLook.seenAfterMs) seams.seen(item);
    }
    const next = Math.min(...[...since.values()].map((from) => from + feedLook.seenAfterMs));
    if (next > at && Number.isFinite(next)) waking = setTimeout(settle, next - at);
  };

  const seenBy = (entries: readonly IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const id = watched.get(entry.target);
      if (id === undefined) continue;
      if (entry.intersectionRatio >= feedLook.seenWhenShown) inView.add(id);
      else inView.delete(id);
    }
    settle();
  };

  const observerIn = (realm: Realm): IntersectionObserver | undefined => {
    if (observing?.realm === realm) return observing.observer;
    observing?.observer.disconnect();
    observing = undefined;
    if (typeof realm.IntersectionObserver !== "function") return undefined;
    const observer = new realm.IntersectionObserver(seenBy, { threshold: feedLook.seenWhenShown });
    for (const element of watched.keys()) observer.observe(element);
    observing = { realm, observer };
    return observer;
  };

  return {
    watch: (id, element) => {
      watched.set(element, id);
      const observer = observerIn(windowOf(element));
      if (observer === undefined) inView.add(id);
      else observer.observe(element);
      return () => {
        watched.delete(element);
        observing?.observer.unobserve(element);
        inView.delete(id);
      };
    },
    settle,
  };
}
