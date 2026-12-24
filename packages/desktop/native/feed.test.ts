import { expect, test } from "bun:test";
import type { FeedItem, FeedPage } from "@keywork-app/protocol";
import { feedEnvelope } from "../../ui/src/feed/testing.ts";
import { session } from "./bridge.ts";
import { sampleSnapshot } from "./sample.ts";
import type { Snapshot } from "./source.ts";
import { garden, lastOf, rowsOf, withTalk } from "./testing.ts";
import { watch } from "./watch.ts";

test("changes and drops apply immediately and survive an older in-flight feed page", async () => {
  const base = sampleSnapshot(1);
  const [one, two] = base.items;
  if (!one || !two) throw new Error("Missing sample rows");
  const page = Promise.withResolvers<FeedPage>();
  const delivered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const changed = { ...one, seq: 2, title: "New invitation" };
  let reads = 0;
  const source: Snapshot = {
    ...base,
    live: {
      feedItems() {
        reads++;
        return page.promise;
      },
      async *events(options) {
        options?.onOpen?.();
        yield feedEnvelope(9, changed);
        yield feedEnvelope(10, two, "dropped");
        yield feedEnvelope(11, two, "changed");
        delivered.resolve();
        await finish.promise;
      },
    },
  };
  const updates: Snapshot[] = [];
  const disconnected = Promise.withResolvers<void>();
  const close = watch(source, (next) => updates.push(next), disconnected.resolve);
  try {
    await delivered.promise;
    const expected = [changed, ...base.items.slice(2)];
    expect(updates.at(-1)?.items).toEqual(expected);
    page.resolve({ items: base.items, seq: 1, gone: [], folded: {}, more: false });
    await Bun.sleep(0);
    expect(updates.at(-1)?.items).toEqual(expected);
    expect(reads).toBe(1);
    finish.resolve();
    await disconnected.promise;
  } finally {
    close();
    finish.resolve();
  }
});

test("another client's seen marker tells the window nothing, and a new delivery reaches the rail and the town", async () => {
  const { talk, item, thread } = garden();
  const own = item({ id: "own", title: "Plan the beds", state: "working" });
  const delivered: FeedItem = { ...own, seq: 3, delivery: "replacement", state: "delivered" };
  const ask = item({ id: "new-ask", seq: 4, state: "needs-you", session: thread.id });
  let items: readonly FeedItem[] = [own];
  const seen = Promise.withResolvers<void>();
  const replace = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const source: Snapshot = {
    ...withTalk(talk, () => items),
    live: {
      async feedItems() {
        return { items: [own], gone: [], folded: {}, seq: 1, more: false };
      },
      async *events(options) {
        options?.onOpen?.();
        await seen.promise;
        yield feedEnvelope(2, { ...own, seq: 2, seenAt: own.at });
        await replace.promise;
        items = [delivered, ask];
        yield feedEnvelope(3, delivered);
        yield feedEnvelope(4, ask);
        yield { id: 5, ts: own.at, sessionId: "", type: "jobs.changed", payload: {} };
        await finish.promise;
      },
    },
  };
  const lines: string[] = [];
  const channel = session(
    "C:/work/garden",
    (line) => lines.push(line),
    async () => source,
  );
  try {
    channel.receive("refresh");
    await Bun.sleep(5);
    expect(lastOf(lines, "town")).toContain("\tWorking\tPlan the beds\t");
    const mark = lines.length;
    seen.resolve();
    await Bun.sleep(5);
    expect(lines).toHaveLength(mark);
    replace.resolve();
    await Bun.sleep(5);
    const { rows } = rowsOf(lastOf(lines, "jobs"));
    expect(rows.map(({ state, group }) => [state, group])).toEqual([
      ["needs-you", "Needs you"],
      ["delivered", rows[1]?.project ?? ""],
    ]);
    expect(lastOf(lines, "town")).toContain("\tNeeds you\t");
  } finally {
    channel.dispose();
    finish.resolve();
  }
});
