import { feedChangeOf } from "@keywork-app/client";
import { type BusEnvelope, type FeedChange, feedChangeKinds } from "@keywork-app/protocol";
import { type FeedHeld, heldAfterChange, nothingHeld } from "../../ui/src/feed/order.ts";
import { activeRows, maxKept, readFeed, type Snapshot } from "./source.ts";

export function watch(
  snapshot: Snapshot,
  receive: (next: Snapshot) => void,
  lost: () => void,
  townChanged?: (roster: boolean) => void,
  heard: (event: BusEnvelope) => void = () => {},
  /** Events may have passed unheard, so whatever follows them has to be read again. */
  missed: () => void = () => {},
) {
  const stop = new AbortController();
  const client = snapshot.live;
  if (!client) return () => stop.abort();
  const { signal } = stop;
  let held: FeedHeld = {
    ...nothingHeld,
    items: new Map(snapshot.items.map((item) => [item.id, item])),
    seq: snapshot.cursor ?? snapshot.items.reduce((seq, item) => Math.max(seq, item.seq), 0),
  };
  let pending = false;
  let duringRead: Set<string> | undefined;
  const timeout = setTimeout(fail, 8000);
  function close() {
    clearTimeout(timeout);
    stop.abort();
  }
  function fail() {
    if (signal.aborted) return;
    close();
    lost();
  }
  function publish(feed: FeedHeld) {
    if (feed.items.size > maxKept) throw new Error("Feed too large");
    held = { ...feed, folded: nothingHeld.folded };
    receive({ ...snapshot, items: activeRows(held), cursor: held.seq });
  }
  function apply(change: FeedChange) {
    const { item } = change;
    if (!feedChangeKinds.includes(change.change) || !item.id || !Number.isSafeInteger(item.seq)) {
      throw new Error("Invalid feed change");
    }
    // Fold and drop events carry the removed item's last sequence, not the removal cursor.
    const removed = change.change === "folded" || change.change === "dropped";
    if (!removed && item.seq <= held.seq) return;
    duringRead?.add(item.id);
    if (duringRead && duringRead.size > maxKept) throw new Error("Too many concurrent changes");
    publish(heldAfterChange(held, change));
  }
  async function catchUp() {
    if (signal.aborted || !client) return;
    pending = true;
    if (duringRead) return;
    try {
      while (pending && !signal.aborted) {
        pending = false;
        duringRead = new Set<string>();
        const read = await readFeed(client, signal);
        if (signal.aborted || pending) continue;
        const items = new Map(read.items);
        for (const id of duringRead) {
          const current = held.items.get(id);
          if (!current) items.delete(id);
          else if (current.seq > read.seq) items.set(id, current);
        }
        publish({ ...read, items, seq: Math.max(read.seq, held.seq) });
      }
    } catch {
      fail();
    } finally {
      duringRead = undefined;
    }
  }
  const events = client.events({
    signal,
    onOpen() {
      clearTimeout(timeout);
      void catchUp();
      missed();
    },
    onNotice(notice) {
      if (notice.kind !== "gap") return;
      void catchUp();
      missed();
    },
    pause: async () => {
      fail();
    },
  });
  void (async () => {
    for await (const envelope of events) {
      if (signal.aborted) return;
      switch (envelope.type) {
        case "creature.changed":
          townChanged?.(true);
          break;
        case "creature.handoff":
        case "creature.worksites":
        case "creature.honours":
          townChanged?.(false);
          break;
      }
      heard(envelope);
      const change = feedChangeOf(envelope);
      if (change) apply(change);
    }
    fail();
  })().catch(fail);
  return close;
}
