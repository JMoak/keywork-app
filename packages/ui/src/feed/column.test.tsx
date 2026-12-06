import "../panes/index.ts";
import type { FeedItem } from "@keywork-app/protocol";
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { feedOf } from "../shell/memory-store-testing.ts";
import { createFeedKeys } from "./actions.ts";
import { createFeedActs } from "./acts.ts";
import { FeedColumn } from "./column.tsx";
import { feedItemsOf } from "./index.ts";
import { feedPicks } from "./picks.ts";
import { createFeedStore } from "./store.ts";
import { feedEnvelope, feedItem, inState, servedFeed } from "./testing.ts";

afterEach(cleanup);

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const waits: FeedItem = {
  ...inState(feedItem("ask", 1, { title: "nightly tests" }), "needs-you", 1),
  needs: { kind: "ask", callId: "call-1", tool: "bash" },
};
const delivered = inState(feedItem("plan", 2, { title: "seat rules" }), "delivered", 2);
const working = feedItem("notes", 3, { title: "release notes" });

async function aColumn(items: readonly FeedItem[] = [waits, delivered, working]) {
  const served = servedFeed(items);
  const bus = feedOf();
  const said: string[] = [];
  const pressed: string[] = [];
  const keys = createFeedKeys();
  const view = render(() => {
    const store = createFeedStore({ client: served.client, feed: bus });
    const acts = createFeedActs({
      store,
      picks: () => feedPicks,
      answering: {
        homeStore: () => {
          throw new Error("nothing is asked here");
        },
        approveKey: () => "ctrl+y",
        acceptGrants: async () => undefined,
        answerQuestion: async () => undefined,
      },
      setOutSet: async () => ({ panes: [], inside: [], arranged: undefined }),
      takeInSet: async () => ({ seats: [] }),
      bringSetForward: () => false,
      paneShowing: () => undefined,
      holdForAPress: () => () => undefined,
      keepOffTheRail: () => () => undefined,
    });
    const press = acts.press;
    const feed = feedItemsOf({
      store,
      acts: {
        ...acts,
        press: (item, from) => {
          pressed.push(typeof item === "string" ? item : item.id);
          return press(item, from);
        },
      },
      picks: () => feedPicks,
      stands: () => "in-front",
    });
    return (
      <FeedColumn
        feed={feed}
        keys={keys}
        looked={false}
        reducedMotion={false}
        creatures={async () => []}
        chordsOf={(action) => (action === "feed.focus" ? ["f6"] : ["shift+f6"])}
        say={(words) => said.push(words)}
      />
    );
  });
  await settle();
  const column = view.container.querySelector(".kw-feed-column") as HTMLElement;
  const list = view.container.querySelector(".kw-feed-items") as HTMLElement;
  return {
    column,
    list,
    keys,
    said,
    pressed,
    posted: served.posted,
    titles: () =>
      [...list.querySelectorAll(".kw-feed-item")].map(
        (row) => row.querySelector(".kw-feed-title")?.textContent,
      ),
    standsOn: () => list.querySelector("[data-cursor]")?.getAttribute("data-item") ?? undefined,
    key: (key: string) => fireEvent.keyDown(list, { key }),
    arrives: async (item: FeedItem) => {
      bus.push([feedEnvelope(item.seq, served.keep(item), "added")]);
      await settle();
    },
  };
}

describe("the feed column", () => {
  it("shows what needs him first and whole, then the rest by time", async () => {
    const { titles, column } = await aColumn();
    expect(titles()).toEqual(["nightly tests", "release notes", "seat rules"]);
    expect(column.querySelector(".kw-feed-needing")?.textContent).toBe("1 needs you");
    expect([...column.querySelectorAll(".kw-feed-key")].map((key) => key.textContent)).toEqual([
      "yonce",
      "ssession",
      "ndeny",
    ]);
  });

  it("lets nothing in while the pointer is over it, and lets it in when the pointer leaves", async () => {
    const { column, titles, arrives } = await aColumn();
    fireEvent.pointerEnter(column);
    await arrives(inState(feedItem("new", 9, { title: "inbox sweep" }), "delivered", 9));
    expect(titles()).toEqual(["nightly tests", "release notes", "seat rules"]);
    expect(column.querySelector('[style*="transform"]')).toBeNull();

    fireEvent.pointerLeave(column);
    await settle();
    expect(titles()).toEqual(["nightly tests", "inbox sweep", "release notes", "seat rules"]);
  });

  it("walks by key with no motion, presses with enter and puts away with x", async () => {
    const { keys, key, standsOn, column, pressed, posted, titles } = await aColumn();
    keys.enter();
    await settle();
    expect(standsOn()).toBe("ask");
    key("j");
    key("j");
    expect(standsOn()).toBe("plan");
    key("k");
    expect(standsOn()).toBe("notes");
    expect(column.querySelector('[style*="transform"]')).toBeNull();

    key("Enter");
    expect(pressed).toEqual(["notes"]);
    key("x");
    await settle();
    expect(posted).toContain("put-away notes");
    expect(titles()).toEqual(["nightly tests", "seat rules"]);
    expect(standsOn()).toBe("plan");

    key("Escape");
    expect(keys.active()).toBe(false);
  });

  it("says an act's own words when it is refused", async () => {
    const { keys, key, said } = await aColumn();
    keys.enter("notes");
    await settle();
    key("Enter");
    await settle();
    expect(said).toEqual(["This has no windows of its own."]);
  });
});
