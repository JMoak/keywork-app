import type { FeedItem, FeedState } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import type { Entered, EnteredWhy } from "./entering.ts";
import { arrivingAs, moveOnBecoming, playedFor, startsApart } from "./moves.ts";
import { feedItem, inState } from "./testing.ts";

const entered = (why: EnteredWhy, state: FeedState = "working"): Entered => ({
  item: inState(feedItem("work", 1), state, 2),
  was: undefined,
  why,
});

const needing: FeedItem = inState(feedItem("ask", 1), "needs-you", 2);
const settled: FeedItem = inState(feedItem("done", 1, { creature: "osk" }), "delivered", 2);

describe("what a change on the feed plays", () => {
  it("plays an arrival for an item that is new or back, and nothing for a new line alone", () => {
    expect(playedFor(entered("added", "delivered"))).toEqual({ plays: "arrival" });
    expect(playedFor(entered("back", "stopped"))).toEqual({ plays: "arrival" });
    expect(playedFor(entered("line", "working"))).toEqual({ plays: "nothing" });
  });

  it("plays the small move that fits the state an item changed to", () => {
    const moves = (
      ["delivered", "stopped", "needs-you", "earned", "working", "replied"] as const
    ).map((state) => [state, moveOnBecoming(state)]);
    expect(moves).toEqual([
      ["delivered", "nod"],
      ["stopped", "shake"],
      ["needs-you", "breathe"],
      ["earned", "hop"],
      ["working", undefined],
      ["replied", undefined],
    ]);
    expect(playedFor(entered("state", "stopped"))).toEqual({ plays: "state", move: "shake" });
  });
});

describe("how an item arrives", () => {
  it("arrives in its creature's mood, and plain when it needs him", () => {
    expect(arrivingAs(settled, "calm", false)).toEqual({
      style: "lift",
      spring: { durationMs: 400, bounce: 0 },
    });
    expect(arrivingAs(settled, "brisk", false)).toEqual({
      style: "pop",
      spring: { durationMs: 300, bounce: 0 },
    });
    expect(arrivingAs(settled, "eager", true)).toMatchObject({
      style: "unfold",
      spring: { durationMs: 320, bounce: 0.15 },
    });
    expect(arrivingAs(needing, "playful", true)).toEqual({ style: "plain" });
  });

  it("pops in the mood's bounce when the creature it would unfold from is not on the page", () => {
    expect(arrivingAs(settled, "eager", false)).toEqual({
      style: "pop",
      spring: { durationMs: 300, bounce: 0.15 },
    });
  });
});

describe("several arriving together", () => {
  it("start in reading order twenty milliseconds apart", () => {
    expect(startsApart([400, 320, 300])).toEqual([0, 20, 40]);
  });

  it("close their gaps so the last is at rest half a second after the first start", () => {
    const starts = startsApart(Array.from({ length: 12 }, () => 400));
    expect(starts).toEqual([...starts].sort((one, other) => one - other));
    expect((starts.at(-1) ?? 0) + 400).toBeLessThanOrEqual(500);
  });
});
