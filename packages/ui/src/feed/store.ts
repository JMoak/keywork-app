import { type FeedItemsClient, feedChangeOf, type ServerFeed } from "@keywork-app/client";
import {
  type Arrangement,
  type FeedChange,
  type FeedItem,
  type FeedPage,
  feedListsAtMost,
  feedRemembersGone,
  isServedRefusal,
} from "@keywork-app/protocol";
import { type Accessor, createMemo, createRoot, createSignal } from "solid-js";
import { onReconnected } from "../shell/surfaces-store.ts";
import {
  type FeedHeld,
  feedOrder,
  heldAfterChange,
  heldAfterPage,
  heldAfterWholeRead,
  needsHim,
  newestFirst,
  nothingHeld,
  onTheFeed,
  openable,
  placeKey,
} from "./order.ts";

export type FeedClient = Pick<
  FeedItemsClient,
  | "feedItems"
  | "seeFeedItem"
  | "putAwayFeedItem"
  | "quietFeedItem"
  | "unquietFeedItem"
  | "setOutFeedItem"
  | "takeInFeedItem"
>;

export interface FeedClock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}

export interface FeedStoreSeams {
  readonly client: FeedClient;
  readonly feed: Pick<ServerFeed, "subscribe" | "onNotice">;
  readonly clock?: FeedClock | undefined;
}

export type FeedStanding = "reading" | "kept" | "unserved";

// Whether the keeper is looking at a conversation right now: its pane is shown and the stead is
// in front.
export type LookingAt = (session: string) => boolean;

// The feed as this console holds it: every item the engine keeps, with the order, the count and
// the latest work of each creature and place worked out from it. Read on a cold start, followed
// through `feed.item`, caught up from the cursor after a reconnect or a restart of the engine. The
// engine ages items into history; a reply that lands in the conversation he is looking at goes
// there at once, since he was there.
export interface FeedStore {
  readonly client: FeedClient;
  readonly standing: Accessor<FeedStanding>;
  readonly items: Accessor<readonly FeedItem[]>;
  readonly history: Accessor<readonly FeedItem[]>;
  readonly needingHim: Accessor<number>;
  readonly folded: Accessor<Readonly<Record<string, number>>>;
  item(id: string): FeedItem | undefined;
  latest(creature: string, directory?: string): FeedItem | undefined;
  latestToOpen(creature: string, directory?: string): FeedItem | undefined;
  arrangementOf(item: FeedItem): Arrangement | undefined;
  lookWith(lookingAt: LookingAt): () => void;
  heard(item: FeedItem): void;
  noteHisAct(id: string): void;
  hisAct(id: string): boolean;
  catchUp(): Promise<void>;
  dispose(): void;
}

export const arrangementsKept = 64;

export const browserClock: FeedClock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export function createFeedStore(seams: FeedStoreSeams): FeedStore {
  return createRoot((dispose) => feedStoreIn(seams, dispose));
}

function feedStoreIn(seams: FeedStoreSeams, dispose: () => void): FeedStore {
  const clock = seams.clock ?? browserClock;
  const [held, setHeld] = createSignal<FeedHeld>(nothingHeld);
  const [standing, setStanding] = createSignal<FeedStanding>("reading");
  const [landed, setLanded] = createSignal<ReadonlyMap<string, Landing>>(new Map());
  const arrangements = new Map<string, Arrangement>();
  const actedOn = new Set<string>();
  const lookers = new Set<LookingAt>();
  let disposed = false;
  let reading: Promise<void> | undefined;
  let changedMeanwhile: Set<string> | undefined;

  const all = createMemo(() =>
    [...held().items.values()].map((item) => asLanded(item, landed().get(item.id))),
  );
  const items = createMemo(() => feedOrder(all().filter(onTheFeed)));
  const history = createMemo(() => newestFirst(all().filter((item) => !onTheFeed(item))));
  const latest = createMemo(() => latestOfEach(all(), () => true));
  const latestToOpen = createMemo(() => latestOfEach(all(), openable));

  const pagesAfter = async (after: number): Promise<FeedPage[] | undefined> => {
    const pages: FeedPage[] = [];
    let cursor = after;
    for (;;) {
      const page = await seams.client.feedItems({ after: cursor, limit: feedListsAtMost });
      if (isServedRefusal(page)) {
        if (page.refused === "unserved") setStanding("unserved");
        return undefined;
      }
      pages.push(page);
      if (!page.more) return pages;
      cursor = page.seq;
    }
  };

  const readWhole = async (): Promise<void> => {
    const meanwhile = new Set<string>();
    changedMeanwhile = meanwhile;
    const pages = await pagesAfter(0).finally(() => {
      changedMeanwhile = undefined;
    });
    if (disposed || pages === undefined) return;
    setHeld((was) => heldAfterWholeRead(was, pages, meanwhile));
    setStanding("kept");
  };

  const readSince = async (): Promise<void> => {
    const from = held().seq;
    const pages = await pagesAfter(from);
    if (disposed || pages === undefined) return;
    const restarted = (pages.at(-1)?.seq ?? from) < from;
    const forgotten = pages.some((page) => page.gone.length >= feedRemembersGone);
    if (restarted || forgotten) return readWhole();
    setHeld((was) => pages.reduce(heldAfterPage, was));
    setStanding("kept");
  };

  const readOnce = (): Promise<void> => (standing() === "kept" ? readSince() : readWhole());

  const catchUp = (): Promise<void> => {
    reading = (reading ?? Promise.resolve()).then(readOnce).catch(() => undefined);
    return reading;
  };

  const landsWhereHeLooks = ({ change, item }: FeedChange): boolean => {
    if (change !== "added" && change !== "changed") return false;
    if (item.state !== "replied" || item.putAwayAt !== null || item.session === null) return false;
    if (held().items.get(item.id)?.stateAt === item.stateAt) return false;
    const session = item.session;
    return [...lookers].some((looking) => looking(session));
  };

  const hadItWhileHeWasThere = (item: FeedItem): void => {
    const at = new Date(clock.now()).toISOString();
    setLanded((was) => new Map([...was, [item.id, { stateAt: item.stateAt, at }]]));
    void Promise.resolve()
      .then(() => seams.client.putAwayFeedItem(item.id))
      .then(() => seams.client.seeFeedItem(item.id))
      .catch(() => undefined);
  };

  const hear = (change: FeedChange): void => {
    changedMeanwhile?.add(change.item.id);
    if (landsWhereHeLooks(change)) hadItWhileHeWasThere(change.item);
    setHeld((was) => heldAfterChange(was, change));
  };

  const stops = [
    seams.feed.subscribe((batch) => {
      for (const envelope of batch) {
        const change = feedChangeOf(envelope);
        if (change !== undefined) hear(change);
        if (envelope.type === "show.arranged") remember(envelope.payload.arrangement);
      }
    }),
    onReconnected(seams.feed, () => void catchUp()),
  ];

  const remember = (arrangement: Arrangement): void => {
    if (arrangement.panes.length === 0) return;
    arrangements.delete(arrangement.sessionId);
    arrangements.set(arrangement.sessionId, arrangement);
    for (const oldest of [...arrangements.keys()].slice(0, -arrangementsKept)) {
      arrangements.delete(oldest);
    }
  };

  void catchUp();

  return {
    client: seams.client,
    standing,
    items,
    history,
    needingHim: createMemo(() => items().filter(needsHim).length),
    folded: () => held().folded,
    item: (id) => {
      const item = held().items.get(id);
      return item === undefined ? undefined : asLanded(item, landed().get(id));
    },
    latest: (creature, directory) => latest().get(keyOf(creature, directory)),
    latestToOpen: (creature, directory) => latestToOpen().get(keyOf(creature, directory)),
    arrangementOf: (item) => {
      const arrangement = item.session === null ? undefined : arrangements.get(item.session);
      const ids = new Set(item.set?.things.flatMap((thing) => thing.setting ?? []) ?? []);
      return arrangement?.panes.some((id) => ids.has(id)) === true ? arrangement : undefined;
    },
    lookWith: (lookingAt) => {
      lookers.add(lookingAt);
      return () => lookers.delete(lookingAt);
    },
    heard: (item) => setHeld((was) => heldAfterChange(was, { change: "changed", item })),
    noteHisAct: (id) => {
      actedOn.add(id);
    },
    hisAct: (id) => actedOn.has(id),
    catchUp,
    dispose: () => {
      disposed = true;
      for (const stop of stops) stop();
      dispose();
    },
  };
}

interface Landing {
  readonly stateAt: string;
  readonly at: string;
}

// Until the engine's own put-away comes back, the reply he watched land reads as put away and
// seen here, so no surface offers it as an arrival in between.
function asLanded(item: FeedItem, landing: Landing | undefined): FeedItem {
  if (landing === undefined || landing.stateAt !== item.stateAt || item.putAwayAt !== null)
    return item;
  return { ...item, putAwayAt: landing.at, seenAt: item.seenAt ?? landing.at };
}

function latestOfEach(
  items: readonly FeedItem[],
  counts: (item: FeedItem) => boolean,
): ReadonlyMap<string, FeedItem> {
  const latest = new Map<string, FeedItem>();
  for (const item of newestFirst(items.filter(counts))) {
    if (item.creature === null) continue;
    const places = item.directory === null ? [] : [placeKey(item.creature, item.directory)];
    for (const key of [item.creature, ...places]) if (!latest.has(key)) latest.set(key, item);
  }
  return latest;
}

function keyOf(creature: string, directory: string | undefined): string {
  return directory === undefined ? creature : placeKey(creature, directory);
}
