import type { FeedItem } from "@keywork-app/protocol";
import {
  type Accessor,
  createEffect,
  createRoot,
  createSignal,
  getOwner,
  on,
  onCleanup,
} from "solid-js";
import type { PausesPort, SteadStands } from "../host/port.ts";
import { feedOrder, needsHim } from "./order.ts";
import { type EnteringPace, feedTimes } from "./picks.ts";
import { browserClock, type FeedClock, type FeedStore } from "./store.ts";

export interface FeedViewSeams {
  readonly store: Pick<FeedStore, "items" | "standing" | "hisAct" | "item">;
  readonly pace: Accessor<EnteringPace>;
  readonly stands: Accessor<SteadStands>;
  readonly pauses?: PausesPort | undefined;
  readonly clock?: FeedClock | undefined;
}

export type EnteredWhy = "added" | "back" | "state" | "line";

// An item that left what the surface shows: put away by him or the engine, folded, or gone. One
// the engine put away by age leaves quietly.
export interface Left {
  readonly item: FeedItem;
  readonly quietly: boolean;
}

export interface Entered {
  readonly item: FeedItem;
  readonly was: FeedItem | undefined;
  readonly why: EnteredWhy;
}

// What one surface shows of the feed. An item that arrives, changes state or gets a new line
// enters by the rule; a change that moves nothing shows at once. Nothing enters or leaves while
// the pointer is over the surface or within half a second of his input on it, and what does not
// need him waits, while the stead is behind, for the pace chosen.
export interface FeedView {
  readonly items: Accessor<readonly FeedItem[]>;
  readonly waiting: Accessor<number>;
  onEnter(listener: (entered: readonly Entered[]) => void): () => void;
  onLeave(listener: (left: readonly Left[]) => void): () => void;
  pointer(over: boolean): void;
  touched(): void;
  dispose(): void;
}

export function createFeedView(seams: FeedViewSeams): FeedView {
  const view = createRoot((dispose) => feedViewIn(seams, dispose));
  if (getOwner() !== null) onCleanup(view.dispose);
  return view;
}

interface Arrival {
  readonly since: number;
  readonly why: EnteredWhy;
  readonly was: FeedItem | undefined;
}

function feedViewIn(seams: FeedViewSeams, dispose: () => void): FeedView {
  const clock = seams.clock ?? browserClock;
  const [shown, setShown] = createSignal<ReadonlyMap<string, FeedItem>>(new Map());
  const [waitingCount, setWaitingCount] = createSignal(0);
  const arrivals = new Map<string, Arrival>();
  const leftEarlier = new Set<string>();
  const listeners = new Set<(entered: readonly Entered[]) => void>();
  const leaveListeners = new Set<(left: readonly Left[]) => void>();
  let current: ReadonlyMap<string, FeedItem> = new Map();
  let kept = false;
  let pointerOver = false;
  let touchedAt = Number.NEGATIVE_INFINITY;
  let foregroundMovedAt = Number.NEGATIVE_INFINITY;
  let pausedAt = Number.NEGATIVE_INFINITY;
  let wake: unknown;
  let asking: unknown;
  let disposed = false;

  const held = (): boolean => pointerOver || clock.now() < touchedAt + feedTimes.afterInputMs;

  const arrivalOf = (item: FeedItem, was: FeedItem | undefined): EnteredWhy | undefined => {
    if (was === undefined) return leftEarlier.has(item.id) ? "back" : "added";
    if (item.stateAt !== was.stateAt) return "state";
    const line = item.line;
    const freshLine = line !== null && line.at === line.since && line.at !== was.line?.at;
    return freshLine ? "line" : undefined;
  };

  const waitsForAPause = (item: FeedItem): boolean =>
    !needsHim(item) && seams.stands() === "behind" && seams.pace() !== "at-once";

  const enterableAt = (item: FeedItem, arrival: Arrival): number => {
    const settled =
      item.state === "stopped" ? arrival.since + feedTimes.stoppedSettlesMs : arrival.since;
    if (!waitsForAPause(item)) return settled;
    if (seams.pace() === "batches") return Math.max(settled, nextBatchAfter(arrival.since));
    const paused = Math.max(foregroundMovedAt, pausedAt) > arrival.since;
    const atTheLatest = arrival.since + feedTimes.pauseAtMostMs;
    return Math.max(settled, paused ? arrival.since : atTheLatest);
  };

  const follow = (): void => {
    const next = new Map(seams.store.items().map((item) => [item.id, item] as const));
    current = next;
    if (!kept) {
      if (seams.store.standing() !== "kept") return;
      kept = true;
      setShown(next);
      return;
    }
    const quietly = new Map(shown());
    let changedQuietly = false;
    for (const item of next.values()) {
      const was = shown().get(item.id);
      const why = arrivalOf(item, was);
      if (why !== undefined) {
        if (!arrivals.has(item.id)) arrivals.set(item.id, { since: clock.now(), why, was });
      } else if (was !== item && was !== undefined && !arrivals.has(item.id)) {
        quietly.set(item.id, item);
        changedQuietly = true;
      }
    }
    for (const id of [...arrivals.keys()]) if (!next.has(id)) arrivals.delete(id);
    if (changedQuietly) setShown(quietly);
    admit();
  };

  const admit = (): void => {
    if (disposed) return;
    clearWake();
    leaveAtOnce();
    if (held()) {
      wakeAt(Math.max(touchedAt + feedTimes.afterInputMs, clock.now()), !pointerOver);
      settleCount();
      return;
    }
    const at = clock.now();
    const entering: Entered[] = [];
    for (const [id, arrival] of arrivals) {
      const item = current.get(id);
      if (item === undefined || enterableAt(item, arrival) > at) continue;
      entering.push({ item, was: arrival.was, why: arrival.why });
      arrivals.delete(id);
    }
    const leaving = [...shown().keys()].filter((id) => !current.has(id));
    const next = new Map(shown());
    for (const { item } of entering) next.set(item.id, item);
    const left = leave(next, leaving);
    if (entering.length > 0 || leaving.length > 0) setShown(next);
    settleCount();
    if (entering.length > 0) tell(entering);
    if (left.length > 0) for (const listener of [...leaveListeners]) listener(left);
    planTheNextLook();
  };

  const leave = (next: Map<string, FeedItem>, ids: readonly string[]): Left[] =>
    ids.flatMap((id) => {
      const was = next.get(id);
      next.delete(id);
      leftEarlier.add(id);
      const item = seams.store.item(id) ?? was;
      return item === undefined ? [] : [{ item, quietly: item.aged }];
    });

  const leaveAtOnce = (): void => {
    const his = [...shown().keys()].filter((id) => !current.has(id) && seams.store.hisAct(id));
    if (his.length === 0) return;
    const next = new Map(shown());
    const left = leave(next, his);
    setShown(next);
    for (const listener of [...leaveListeners]) listener(left);
  };

  const tell = (entering: readonly Entered[]): void => {
    const order = new Map(
      feedOrder(entering.map(({ item }) => item)).map((item, at) => [item.id, at]),
    );
    const inOrder = [...entering].sort(
      (one, other) => (order.get(one.item.id) ?? 0) - (order.get(other.item.id) ?? 0),
    );
    for (const listener of [...listeners]) listener(inOrder);
  };

  const planTheNextLook = (): void => {
    const moments = [...arrivals].flatMap(([id, arrival]) => {
      const item = current.get(id);
      return item === undefined ? [] : [enterableAt(item, arrival)];
    });
    if (moments.length > 0) wakeAt(Math.min(...moments), true);
    askForPausesWhileNeeded();
  };

  const wakeAt = (moment: number, armed: boolean): void => {
    if (!armed) return;
    wake = clock.setTimeout(admit, Math.max(0, moment - clock.now()));
  };

  const clearWake = (): void => {
    if (wake !== undefined) clock.clearTimeout(wake);
    wake = undefined;
  };

  const waitingOnAPause = (): boolean =>
    seams.pace() === "next-pause" &&
    [...arrivals.keys()].some((id) => {
      const item = current.get(id);
      return item !== undefined && waitsForAPause(item);
    });

  const askForPausesWhileNeeded = (): void => {
    const needed = seams.pauses !== undefined && waitingOnAPause();
    if (!needed && asking !== undefined) {
      clock.clearTimeout(asking);
      asking = undefined;
    }
    if (needed && asking === undefined) askIdle();
  };

  const askIdle = (): void => {
    asking = clock.setTimeout(() => {
      asking = undefined;
      void seams.pauses?.idleSeconds().then(
        (seconds) => {
          if (disposed) return;
          if (seconds >= feedTimes.pauseIdleSeconds) pausedAt = clock.now();
          admit();
        },
        () => undefined,
      );
    }, feedTimes.idleAskedEveryMs);
  };

  const settleCount = (): void => {
    setWaitingCount(arrivals.size);
  };

  createEffect(on(seams.store.items, follow));
  createEffect(on(seams.store.standing, follow, { defer: true }));
  createEffect(on([seams.stands, seams.pace], admit, { defer: true }));
  const unfollowForeground = seams.pauses?.onForegroundMoved(() => {
    foregroundMovedAt = clock.now();
    admit();
  });

  return {
    items: () => feedOrder(shown().values()),
    waiting: waitingCount,
    onEnter: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onLeave: (listener) => {
      leaveListeners.add(listener);
      return () => leaveListeners.delete(listener);
    },
    pointer: (over) => {
      pointerOver = over;
      admit();
    },
    touched: () => {
      touchedAt = clock.now();
      admit();
    },
    dispose: () => {
      disposed = true;
      clearWake();
      if (asking !== undefined) clock.clearTimeout(asking);
      unfollowForeground?.();
      listeners.clear();
      leaveListeners.clear();
      dispose();
    },
  };
}

function nextBatchAfter(moment: number): number {
  return (Math.floor(moment / feedTimes.batchEveryMs) + 1) * feedTimes.batchEveryMs;
}
