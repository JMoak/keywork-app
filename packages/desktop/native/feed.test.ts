import { expect, test } from "bun:test";
import type { FeedPage } from "@keywork-app/protocol";
import { feedEnvelope } from "../../ui/src/feed/testing.ts";
import { session } from "./bridge.ts";
import { sampleSnapshot } from "./sample.ts";
import type { Snapshot } from "./source.ts";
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

test("another client's seen marker keeps the file reader open but a new delivery closes it", async () => {
  const base = sampleSnapshot(1);
  const first = base.items[0];
  if (!first) throw new Error("Missing sample row");
  const seen = Promise.withResolvers<void>();
  const replace = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const source: Snapshot = {
    ...base,
    live: {
      async feedItems() {
        return { items: base.items, gone: [], folded: {}, seq: 1, more: false };
      },
      async *events(options) {
        options?.onOpen?.();
        await seen.promise;
        yield feedEnvelope(2, { ...first, seq: 2, seenAt: first.at });
        yield feedEnvelope(3, { ...first, id: "new-ask", seq: 3, state: "needs-you" });
        await replace.promise;
        yield feedEnvelope(4, { ...first, seq: 4, delivery: "replacement" });
        await finish.promise;
      },
    },
  };
  const lines: string[] = [];
  const channel = session(
    "",
    "workspace",
    (line) => lines.push(line),
    async () => source,
  );
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    channel.receive("open 1 0 1");
    await Bun.sleep(0);
    seen.resolve();
    await Bun.sleep(0);
    expect(lines.filter((line) => line.startsWith("feed\t"))).toHaveLength(1);
    expect(lines.find((line) => line.startsWith("requests\t1\t1\t"))).toContain("needs-you");
    channel.receive("cycle 1");
    await Bun.sleep(0);
    expect(lines.filter((line) => line.startsWith("reading\t")).at(-1)).toContain("brief.md");
    replace.resolve();
    await Bun.sleep(0);
    expect(lines.some((line) => line.startsWith("feed\t2\t"))).toBe(true);
    channel.receive("cycle 1");
    await Bun.sleep(0);
    expect(lines.filter((line) => line.startsWith("reading\t"))).toHaveLength(2);
  } finally {
    channel.dispose();
    finish.resolve();
  }
});
