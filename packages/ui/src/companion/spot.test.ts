import { createRoot, createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feedItem, inState } from "../feed/testing.ts";
import { needingHim } from "../small-stead/companion-item.ts";
import { changesHandsEveryMs, createSpot, type Standing, whoStands } from "./spot.ts";

const seated = ["moss", "pip", "wren"];
const follows: Standing = {
  staysAs: undefined,
  chosen: "wren",
  passedOver: undefined,
  last: undefined,
};
const needs = (creature: string, at: number) =>
  inState(feedItem(`${creature}-${at}`, at, { creature }), "needs-you", at);

describe("who stands as the companion", () => {
  it("is the creature of the newest item that needs him, else whoever last took the spot, else his choice", () => {
    const waiting = needingHim([needs("moss", 3), needs("pip", 5), feedItem("idle", 9)]);
    expect(whoStands(follows, waiting, seated)).toBe("pip");
    expect(whoStands({ ...follows, last: "pip" }, [], seated)).toBe("pip");
    expect(whoStands(follows, [], seated)).toBe("wren");
    expect(whoStands({ ...follows, chosen: undefined }, [], seated)).toBe("moss");
  });

  it("stays as the creature he said it stays as, whatever needs him and whoever he chose since", () => {
    const waiting = needingHim([needs("pip", 5)]);
    expect(whoStands({ ...follows, staysAs: "moss", last: "pip" }, waiting, seated)).toBe("moss");
    expect(whoStands({ ...follows, staysAs: "gone" }, waiting, seated)).toBe("pip");
  });

  it("after a restart is whoever needs him then, else his last choice", () => {
    const restarted: Standing = { ...follows, chosen: "pip" };
    expect(whoStands(restarted, needingHim([needs("moss", 2)]), seated)).toBe("moss");
    expect(whoStands(restarted, [], seated)).toBe("pip");
  });

  it("keeps the one he pressed until a later need: what already needed him does not take it back", () => {
    const pressed: Standing = { ...follows, last: "wren", passedOver: needs("pip", 5).stateAt };
    expect(whoStands(pressed, needingHim([needs("moss", 3), needs("pip", 5)]), seated)).toBe(
      "wren",
    );
    expect(whoStands(pressed, needingHim([needs("pip", 5), needs("moss", 7)]), seated)).toBe(
      "moss",
    );
  });

  it("passes over an item about nobody seated here, and can return to his creature instead", () => {
    const waiting = needingHim([needs("moss", 3), needs("stranger", 8)]);
    expect(whoStands(follows, waiting, seated)).toBe("moss");
    expect(whoStands({ ...follows, last: "moss" }, [], seated, "returns")).toBe("wren");
  });
});

describe("when the spot changes hands", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const spotOf = (first: string) =>
    createRoot((dispose) => {
      const [named, name] = createSignal<string | undefined>(first);
      const [held, hold] = createSignal(false);
      const spot = createSpot({ named, held });
      return { spot, name, hold, dispose };
    });

  it("waits while he is with the companion and then goes to whoever the rule names by then", () => {
    const at = spotOf("wren");
    expect(at.spot.standing()).toBe("wren");
    at.hold(true);
    at.name("moss");
    at.name("pip");
    vi.advanceTimersByTime(changesHandsEveryMs * 3);
    expect(at.spot.standing()).toBe("wren");
    at.hold(false);
    expect(at.spot.standing()).toBe("pip");
    at.dispose();
  });

  it("changes at most once in four seconds: a burst settles on the newest, not through each", () => {
    const at = spotOf("wren");
    const seen: (string | undefined)[] = [];
    at.name("moss");
    seen.push(at.spot.standing());
    vi.advanceTimersByTime(1_000);
    at.name("pip");
    seen.push(at.spot.standing());
    vi.advanceTimersByTime(1_000);
    at.name("wren");
    at.name("pip");
    vi.advanceTimersByTime(changesHandsEveryMs - 2_001);
    seen.push(at.spot.standing());
    vi.advanceTimersByTime(1);
    seen.push(at.spot.standing());
    expect(seen).toEqual(["moss", "moss", "moss", "pip"]);
    at.dispose();
  });

  it("changes at once at his own act, held or not, and counts that change too", () => {
    const at = spotOf("wren");
    at.hold(true);
    at.name("moss");
    expect(at.spot.standing()).toBe("wren");
    at.spot.takeNow();
    expect(at.spot.standing()).toBe("moss");
    at.hold(false);
    at.name("pip");
    vi.advanceTimersByTime(changesHandsEveryMs - 1);
    expect(at.spot.standing()).toBe("moss");
    vi.advanceTimersByTime(1);
    expect(at.spot.standing()).toBe("pip");
    at.dispose();
  });
});
