import { createEffect, createRoot, createSignal } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { feedLook } from "./look.ts";
import { feedTimes } from "./picks.ts";
import { lookingAtFeed, watchWhatHeSees } from "./seen.ts";
import { feedItem, inState } from "./testing.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("leaves a failure unread in a focused but unattended feed until he returns", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", undefined);
  const item = inState(feedItem("tests", 1), "stopped", 2);
  const seen = vi.fn();
  const [front, setFront] = createSignal(true);
  let idle = 120;
  const dispose = createRoot((dispose) => {
    const looked = lookingAtFeed(front, { idleSeconds: async () => idle });
    const watch = watchWhatHeSees({ looked, itemOf: () => item, seen });
    watch.watch(item.id, document.createElement("div"));
    createEffect(watch.settle);
    return dispose;
  });
  try {
    await vi.advanceTimersByTimeAsync(feedLook.seenAfterMs * 2);
    expect(seen).not.toHaveBeenCalled();
    idle = 0;
    await vi.advanceTimersByTimeAsync(feedTimes.idleAskedEveryMs);
    setFront(false);
    await vi.advanceTimersByTimeAsync(feedLook.seenAfterMs);
    expect(seen).not.toHaveBeenCalled();
    setFront(true);
    await vi.advanceTimersByTimeAsync(feedLook.seenAfterMs);
    expect(seen).toHaveBeenCalledWith(item);
  } finally {
    dispose();
  }
});
