import type {
  BusEnvelope,
  FeedChangeKind,
  FeedItem,
  FeedPage,
  FeedState,
  ServedRefusal,
} from "@keywork-app/protocol";
import type { FeedClient } from "./store.ts";

export function feedItem(id: string, seq: number, overrides: Partial<FeedItem> = {}): FeedItem {
  const at = minute(seq);
  return {
    id,
    seq,
    creature: "osk",
    about: { kind: "thread" },
    title: `work ${id}`,
    state: "working",
    line: null,
    needs: null,
    tier: "log",
    held: false,
    stale: false,
    session: `session-${id}`,
    project: null,
    directory: "/work/app",
    delivery: null,
    files: [],
    set: null,
    at,
    stateAt: at,
    changedAt: at,
    settledAt: null,
    seenAt: null,
    openedAt: null,
    quietedAt: null,
    putAwayAt: null,
    aged: false,
    ...overrides,
  };
}

export function inState(item: FeedItem, state: FeedState, seq: number): FeedItem {
  const at = minute(seq);
  const settles = state !== "working" && state !== "needs-you";
  return {
    ...item,
    seq,
    state,
    stateAt: at,
    changedAt: at,
    settledAt: settles ? at : null,
    seenAt: null,
    putAwayAt: null,
  };
}

export function feedEnvelope(
  id: number,
  item: FeedItem,
  change: FeedChangeKind = "changed",
): BusEnvelope<"feed.item"> {
  return {
    id,
    ts: item.changedAt,
    sessionId: "",
    type: "feed.item",
    payload: { change, item },
  };
}

export function minute(at: number): string {
  return new Date(Date.UTC(2026, 11, 5, 10, at)).toISOString();
}

// A feed served from what the test keeps: pages after a cursor, as the engine answers them.
export function servedFeed(start: readonly FeedItem[] = []) {
  const kept = new Map(start.map((item) => [item.id, item] as const));
  const gone: { id: string; seq: number }[] = [];
  const asked: number[] = [];
  const posted: string[] = [];
  let seq = Math.max(0, ...start.map((item) => item.seq));
  const page = (after: number): FeedPage => ({
    items: [...kept.values()].filter((item) => item.seq > after).sort((a, b) => a.seq - b.seq),
    gone: gone.filter((each) => each.seq > after).map((each) => each.id),
    folded: {},
    seq,
    more: false,
  });
  const answered = (id: string, edit: (item: FeedItem) => FeedItem): FeedItem | ServedRefusal => {
    const item = kept.get(id);
    if (item === undefined) return { refused: "missing", detail: "no such item" };
    const next = { ...edit(item), seq: ++seq };
    kept.set(id, next);
    return next;
  };
  const client: FeedClient = {
    feedItems: async (pageAsked = {}) => {
      asked.push(pageAsked.after ?? 0);
      return page(pageAsked.after ?? 0);
    },
    seeFeedItem: async (id) => {
      posted.push(`seen ${id}`);
      return answered(id, (item) => ({ ...item, seenAt: item.seenAt ?? minute(seq) }));
    },
    putAwayFeedItem: async (id) => {
      posted.push(`put-away ${id}`);
      return answered(id, (item) => ({ ...item, putAwayAt: minute(seq) }));
    },
    quietFeedItem: async (id) => answered(id, (item) => ({ ...item, quietedAt: minute(seq) })),
    unquietFeedItem: async (id) => answered(id, (item) => ({ ...item, quietedAt: null })),
    setOutFeedItem: async (id) => ({ refused: "conflict", detail: `nothing set out for ${id}` }),
    takeInFeedItem: async (id) => ({ refused: "conflict", detail: `nothing taken in for ${id}` }),
  };
  return {
    client,
    asked,
    posted,
    keep: (item: FeedItem): FeedItem => {
      seq = Math.max(seq, item.seq);
      kept.set(item.id, item);
      return item;
    },
    forget: (id: string): void => {
      kept.delete(id);
      gone.push({ id, seq: ++seq });
    },
    restartFrom: (cursor: number): void => {
      seq = cursor;
    },
    cursor: () => seq,
  };
}
