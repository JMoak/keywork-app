import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import { feedOf } from "../shell/memory-store-testing.ts";
import { createFeedStore, type FeedStore } from "./store.ts";
import { feedEnvelope, feedItem, inState, minute, servedFeed } from "./testing.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function heldStore(served: ReturnType<typeof servedFeed>) {
  const feed = feedOf();
  const store = createRoot(() => createFeedStore({ client: served.client, feed }));
  return { feed, store };
}

const ids = (store: FeedStore) => store.items().map((item) => item.id);

describe("the feed as the console holds it", () => {
  it("puts needs-you first, oldest first, then the rest newest first, and moves an item only when its state changes", async () => {
    const served = servedFeed([
      feedItem("old-ask", 1, { state: "needs-you" }),
      feedItem("working", 2),
      feedItem("new-ask", 3, { state: "needs-you" }),
      inState(feedItem("delivered", 4), "delivered", 4),
      feedItem("put-away", 5, { state: "needs-you", putAwayAt: minute(5) }),
    ]);
    const { feed, store } = heldStore(served);
    await settle();

    expect(ids(store)).toEqual(["old-ask", "new-ask", "delivered", "working"]);
    expect(store.needingHim()).toBe(2);
    expect(store.history().map((item) => item.id)).toEqual(["put-away"]);

    const working = store.item("working");
    if (working === undefined) throw new Error("the working item was read");
    const line = {
      text: "Writing the plan.",
      by: "creature" as const,
      at: minute(6),
      since: minute(6),
    };
    feed.push([feedEnvelope(6, { ...working, seq: 6, line })]);
    expect(ids(store)).toEqual(["old-ask", "new-ask", "delivered", "working"]);
    expect(store.item("working")?.line?.text).toBe("Writing the plan.");

    feed.push([feedEnvelope(7, inState(working, "replied", 7))]);
    expect(ids(store)).toEqual(["old-ask", "new-ask", "working", "delivered"]);

    feed.push([feedEnvelope(8, { ...working, seq: 3, title: "an older copy" })]);
    expect(store.item("working")?.state).toBe("replied");
  });

  it("catches up from its cursor after a reconnect, dropping what left the feed", async () => {
    const served = servedFeed([feedItem("a", 1), feedItem("b", 2)]);
    const { feed, store } = heldStore(served);
    await settle();
    feed.connect();

    served.keep(inState(feedItem("a", 1), "delivered", 3));
    served.forget("b");
    feed.connect();
    await settle();

    expect(served.asked).toEqual([0, 2]);
    expect(ids(store)).toEqual(["a"]);
    expect(store.item("a")?.state).toBe("delivered");

    feed.push([feedEnvelope(9, { ...feedItem("a", 9), putAwayAt: minute(9) }, "folded")]);
    expect(store.item("a")).toBeUndefined();
    expect(store.folded()).toEqual({ osk: 1 });
  });

  it("reads the whole feed again when the engine comes back with an older cursor", async () => {
    const served = servedFeed([feedItem("a", 10), feedItem("b", 11)]);
    const { feed, store } = heldStore(served);
    await settle();
    feed.connect();

    served.forget("a");
    served.forget("b");
    served.restartFrom(1);
    served.keep(feedItem("c", 1));
    feed.connect();
    await settle();

    expect(served.asked).toEqual([0, 11, 0]);
    expect(ids(store)).toEqual(["c"]);
  });

  it("puts away at once a reply that lands in the conversation he is looking at, and only a reply", async () => {
    const asked = feedItem("watched", 1, { state: "needs-you" });
    const served = servedFeed([asked]);
    const { feed, store } = heldStore(served);
    await settle();
    store.lookWith((session) => session === "session-watched");

    expect(ids(store)).toEqual(["watched"]);
    const replied = served.keep(inState(asked, "replied", 2));
    feed.push([feedEnvelope(2, replied)]);
    expect(ids(store)).toEqual([]);
    expect(store.item("watched")?.seenAt).not.toBeNull();

    feed.push([feedEnvelope(3, { ...replied, seq: 3, held: true })]);
    expect(ids(store)).toEqual([]);
    await settle();
    expect(served.posted).toEqual(["put-away watched", "seen watched"]);

    feed.push([feedEnvelope(9, inState(replied, "needs-you", 9))]);
    expect(ids(store)).toEqual(["watched"]);
  });
});
