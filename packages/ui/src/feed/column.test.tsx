import "../panes/index.ts";
import type { FeedItem } from "@keywork-app/protocol";
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerWaitMs, typingWaitMs } from "../page/ask-card-guard.ts";
import { type AskClockInHand, holdTheAskClock } from "../page/ask-card-guard-testing.ts";
import { busyDay } from "../shell/busy-day-testing.ts";
import { feedOf } from "../shell/memory-store-testing.ts";
import { createFeedKeys } from "./actions.ts";
import { createFeedActs, type FeedActs } from "./acts.ts";
import { createFeedCast } from "./cast.ts";
import { FeedColumn } from "./column.tsx";
import { feedItemsOf } from "./index.ts";
import { FeedList } from "./list.tsx";
import { feedPicks, feedTimes } from "./picks.ts";
import { createFeedStore } from "./store.ts";
import { feedEnvelope, feedItem, inState, servedFeed } from "./testing.ts";

let clock: AskClockInHand | undefined;
afterEach(() => {
  cleanup();
  clock?.pass(typingWaitMs);
  clock?.release();
  clock = undefined;
  vi.useRealTimers();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const wholeCommand = `echo ${"file ".repeat(16)}&&\n  bun test`;
const waits: FeedItem = {
  ...inState(feedItem("ask", 1, { title: "nightly tests" }), "needs-you", 1),
  needs: { kind: "ask", callId: "call-1", tool: "bash" },
};
const delivered = inState(feedItem("plan", 2, { title: "seat rules" }), "delivered", 2);
const working = feedItem("notes", 3, { title: "release notes" });

async function aColumn(
  items: readonly FeedItem[] | ReturnType<typeof busyDay> = [waits, delivered, working],
  answer?: FeedActs["answer"],
  rowCommand?: string,
) {
  const served = "client" in items ? items.served : servedFeed(items);
  const day = "client" in items ? items : undefined;
  const bus = feedOf();
  const said: string[] = [];
  const pressed: string[] = [];
  const keys = createFeedKeys();
  const view = render(() => {
    const store = createFeedStore({ client: day?.client ?? served.client, feed: bus });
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
        answer: answer ?? acts.answer,
        press: (item, from) => {
          pressed.push(typeof item === "string" ? item : item.id);
          return press(item, from);
        },
      },
      picks: () => feedPicks,
      stands: () => "in-front",
      readAsks: async () =>
        day?.asks ?? [
          {
            callId: "call-1",
            sessionId: "session-ask",
            tool: "bash",
            arguments: { command: rowCommand ?? wholeCommand },
            askedAt: waits.stateAt,
          },
        ],
    });
    if (rowCommand !== undefined) {
      const view = feed.view();
      const cast = createFeedCast({ creatures: async () => day?.cast ?? [] });
      return (
        <FeedList
          feed={feed}
          view={view}
          items={view.items()}
          form="row"
          cast={cast}
          keys={keys}
          label="Feed"
          looked={false}
          reducedMotion
          say={(words) => said.push(words)}
        />
      );
    }
    return (
      <FeedColumn
        feed={feed}
        keys={keys}
        looked={false}
        reducedMotion={false}
        creatures={async () => day?.cast ?? []}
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
  it("keeps the long name and title available beside the whole busy-day request", async () => {
    const day = busyDay();
    const { column, list } = await aColumn(day);
    const first = list.querySelector(".kw-feed-item");
    expect(column.querySelector(".kw-feed-needing")?.textContent).toBe("3 need you");
    expect(first?.querySelector(".kw-feed-name")?.getAttribute("title")).toBe(day.cast[1]?.name);
    expect(first?.querySelector(".kw-feed-title")?.getAttribute("title")).toBe(
      day.items.find((item) => item.id === "tests")?.title,
    );
    expect(first?.querySelector(".kw-feed-command")?.textContent).toBe(day.command);
    const parts = first?.querySelectorAll(".kw-feed-part") ?? [];
    expect([...parts].slice(0, 5).map((part) => part.textContent)).toEqual([
      "bun",
      "test",
      "garden/",
      "paths/",
      "eastern-walk-1.test.ts",
    ]);
    expect(list.querySelector('[data-item="work-317"] .kw-feed-title')?.textContent).toBe(
      "Orchard · bed 317",
    );
    expect(list.querySelector('[data-item="work-316"] .kw-feed-place')?.textContent).toBe(
      " · Meadow",
    );
  });

  it("opens a cut command instead of letting hidden keys answer it", async () => {
    clock = holdTheAskClock();
    const answer = vi.fn(async () => undefined);
    const day = busyDay();
    const { list, keys, key, pressed } = await aColumn(day, answer, day.command);
    const row = list.querySelector('[data-item="tests"]');
    expect(row?.querySelector(".kw-feed-open")?.textContent).toBe("enter opens");
    expect(row?.querySelector(".kw-feed-key:not([disabled])")).toBeNull();
    const editKeys = list.querySelectorAll('[data-item="notes"] .kw-feed-key');
    expect([...editKeys].map((button) => button.textContent)).toEqual(["y once", "n deny"]);
    keys.enter();
    clock.pass(answerWaitMs);
    for (const letter of ["y", "s", "n"]) key(letter);
    expect(answer).not.toHaveBeenCalled();
    key("Enter");
    expect(pressed).toEqual(["tests"]);
  });

  it("keeps long numbered choices compact with their accessible names intact", async () => {
    const choices = [
      { id: "retry", label: "Try the last step again" },
      { id: "model", label: "Choose another model to finish this work" },
      { id: "off", label: "Turn this routine off" },
    ];
    const item: FeedItem = {
      ...waits,
      needs: { kind: "question", questionId: "next", choices },
    };
    const { list } = await aColumn([item], undefined, "");
    const buttons = [...list.querySelectorAll(".kw-feed-key")];
    expect(buttons.map((button) => button.textContent)).toEqual(["1", "2", "3"]);
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(
      choices.map((choice) => choice.label),
    );
  });

  it("offers labelled keys for a whole row command and rechecks its width at the press", async () => {
    clock = holdTheAskClock();
    const answer = vi.fn(async () => undefined);
    let room = 90;
    const layout = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    layout.mockImplementation(function (this: HTMLElement) {
      const width = this.matches(".kw-feed-command") ? room : 90;
      return new DOMRect(0, 0, width, 16);
    });
    try {
      const { list, keys, key } = await aColumn([waits], answer, "bun test");
      keys.enter();
      clock.pass(answerWaitMs);
      expect(
        [...list.querySelectorAll(".kw-feed-key:not([disabled])")].map((el) => el.textContent),
      ).toEqual(["y once", "s session", "n deny"]);
      room = 89;
      key("s");
      expect(answer).not.toHaveBeenCalled();
      room = 90;
      key("y");
      expect(answer).toHaveBeenCalledOnce();
    } finally {
      layout.mockRestore();
    }
  });

  it("walks to the end of a busy day and counts the rows the fold actually opens", async () => {
    const { keys, key, column, list, standsOn } = await aColumn(busyDay());
    keys.enter();
    key("End");
    const fold = list.querySelector(".kw-feed-fold");
    expect(fold?.getAttribute("aria-selected")).toBe("true");
    expect(fold?.textContent).toBe("History · 200");
    key("Enter");
    const past = list.querySelectorAll("[data-history]");
    expect(past).toHaveLength(60);
    expect(fold?.textContent).toBe(`History · ${past.length} of 200`);
    expect(fold?.getAttribute("aria-label")).toBe("History, 60 of 200 put away, shown");
    const more = () => list.querySelector<HTMLButtonElement>("#kw-feed-more");
    const counted = () => column.querySelector(".kw-feed-older")?.textContent;
    expect(counted()).toBe("and 96 older, kept as a count");
    key("End");
    expect(more()?.textContent).toBe("show 60 of 140 older");
    expect(list.getAttribute("aria-activedescendant")).toBe(more()?.id);
    key("ArrowUp");
    expect(standsOn()).toBe("work-141");
    key("ArrowDown");
    key("Enter");
    expect(standsOn()).toBe("work-140");
    expect(fold?.textContent).toBe("History · 120 of 200");
    expect(more()?.textContent).toBe("show 60 of 80 older");
    more()?.click();
    expect(standsOn()).toBe("work-80");
    expect(fold?.textContent).toBe("History · 180 of 200");
    expect(more()?.textContent).toBe("show 20 older");
    key("End");
    key("Enter");
    expect(standsOn()).toBe("work-20");
    expect(more()).toBeNull();
    expect(fold?.textContent).toBe("History · 200");
    expect(counted()).toBe("and 96 older, kept as a count");
    expect(
      [...list.querySelectorAll("[data-history]")].map((row) => row.getAttribute("data-item")),
    ).toEqual(Array.from({ length: 200 }, (_, i) => `work-${200 - i}`));
    key("End");
    expect(standsOn()).toBe("work-1");
    key("Home");
    expect(standsOn()).toBe("tests");
  });

  it("shows what needs him first and whole, then the rest by time", async () => {
    const { titles, column } = await aColumn();
    expect(titles()).toEqual(["nightly tests", "release notes", "seat rules"]);
    expect(column.querySelector(".kw-feed-command")?.textContent).toBe(wholeCommand);
    expect(column.querySelector(".kw-feed-needing")?.textContent).toBe("1 needs you");
    expect([...column.querySelectorAll(".kw-feed-key")].map((key) => key.textContent)).toEqual([
      "y once",
      "s session",
      "n deny",
    ]);
  });

  it("does not offer answers for a command it could not match to its session", async () => {
    const { column } = await aColumn([{ ...waits, session: "another" }]);
    expect(column.querySelector(".kw-feed-key")).toBeNull();
    const reason = "Full command unavailable. Open the request.";
    expect(column.querySelector(".kw-feed-missing")?.textContent).toBe(reason);
    expect(column.querySelector(".kw-feed-item")?.getAttribute("aria-label")).toContain(reason);
  });

  it("refuses an answer from a card held over a newer request for the same work", async () => {
    clock = holdTheAskClock();
    const { column, keys, key, arrives, said } = await aColumn();
    keys.enter();
    fireEvent.pointerEnter(column);
    await arrives(inState(waits, "working", 8));
    await arrives({
      ...inState(waits, "needs-you", 9),
      needs: { kind: "ask", callId: "call-2", tool: "bash" },
    });
    clock.pass(answerWaitMs);
    key("y");
    await settle();
    expect(said).toEqual(["The request changed. No answer was sent."]);
  });

  it("marks the press and key holds separately and announces an early key once per hold", async () => {
    clock = holdTheAskClock();
    const answer = vi.fn(async () => undefined);
    const { list, keys, key, column } = await aColumn([waits], answer);
    keys.enter();
    const chip = list.querySelector<HTMLButtonElement>(".kw-feed-key");
    const hint = chip?.querySelector("kbd");
    const polite = column.querySelector('[aria-live="polite"]');
    expect(chip?.getAttribute("aria-disabled")).toBe("true");
    expect(chip?.hasAttribute("data-waiting")).toBe(true);
    expect(hint?.hasAttribute("data-waiting")).toBe(true);
    chip?.click();
    clock.pass(answerWaitMs - 1);
    key("y");
    expect(polite?.textContent).toBe("a moment");
    const spoken = polite?.firstChild;
    key("y");
    expect(polite?.firstChild).toBe(spoken);
    expect(answer).not.toHaveBeenCalled();
    clock.pass(1);
    expect(chip?.hasAttribute("aria-disabled")).toBe(false);
    expect(chip?.hasAttribute("data-waiting")).toBe(false);
    expect(hint?.hasAttribute("data-waiting")).toBe(true);
    clock.pass(typingWaitMs);
    expect(polite?.textContent).toBe("");
    expect(hint?.hasAttribute("data-waiting")).toBe(false);
    key("y");
    expect(answer).toHaveBeenCalledOnce();
  });

  it("steps to the next request after a key answer and waits for quiet keys again", async () => {
    clock = holdTheAskClock();
    const next = inState(
      feedItem("next", 2, {
        needs: { kind: "ask", callId: "call-2", tool: "write" },
      }),
      "needs-you",
      2,
    );
    const answer = vi.fn(async () => undefined);
    const { keys, key, standsOn, arrives } = await aColumn([waits, next], answer);
    keys.enter();
    clock.pass(answerWaitMs);
    vi.useFakeTimers();
    key("y");
    const arriving = arrives(inState(waits, "working", 3));
    await vi.advanceTimersByTimeAsync(feedTimes.afterInputMs);
    await arriving;
    expect(standsOn()).toBe("next");
    clock.pass(answerWaitMs - 1);
    key("y");
    expect(answer).toHaveBeenCalledTimes(1);
    clock.pass(answerWaitMs);
    key("y");
    expect(answer).toHaveBeenLastCalledWith(
      next,
      expect.objectContaining({ callId: "call-2" }),
      "key",
    );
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

  it("keeps a permission request on the feed when he tries to put it away", async () => {
    const { keys, key, posted, said, column } = await aColumn();
    keys.enter();
    key("x");
    key("Delete");
    await settle();
    expect(posted).not.toContain("put-away ask");
    expect(said).toEqual(["Answer it first, or open it.", "Answer it first, or open it."]);
    expect(column.querySelector('[data-item="ask"] [title$="(x)"]')).toBeNull();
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
