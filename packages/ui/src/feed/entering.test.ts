import type { FeedItem } from "@keywork-app/protocol";
import { createRoot, createSignal } from "solid-js";
import { describe, expect, it } from "vitest";
import type { ForegroundMoved, SteadStands } from "../host/port.ts";
import { createFeedView, type Entered } from "./entering.ts";
import { feedOrder } from "./order.ts";
import type { EnteringPace } from "./picks.ts";
import type { FeedClock } from "./store.ts";
import { feedItem, inState } from "./testing.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function handClock(): FeedClock & { advance(ms: number): Promise<void> } {
  let at = 0;
  let next = 0;
  const timers = new Map<number, { readonly due: number; readonly run: () => void }>();
  return {
    now: () => at,
    setTimeout: (run, ms) => {
      next += 1;
      timers.set(next, { due: at + ms, run });
      return next;
    },
    clearTimeout: (timer) => {
      timers.delete(timer as number);
    },
    advance: async (ms) => {
      const until = at + ms;
      for (;;) {
        const [key, timer] =
          [...timers]
            .filter(([, each]) => each.due <= until)
            .sort(([, a], [, b]) => a.due - b.due)[0] ?? [];
        if (key === undefined || timer === undefined) break;
        timers.delete(key);
        at = timer.due;
        timer.run();
        await settle();
      }
      at = until;
    },
  };
}

function aSurface(options: { pace?: EnteringPace; stands?: SteadStands } = {}) {
  const clock = handClock();
  const [items, setItems] = createSignal<readonly FeedItem[]>([feedItem("there", 1)]);
  const [pace] = createSignal<EnteringPace>(options.pace ?? "next-pause");
  const [stands, setStands] = createSignal<SteadStands>(options.stands ?? "behind");
  const moves = new Set<(moved: ForegroundMoved) => void>();
  let idle = 0;
  const entered: string[][] = [];
  const view = createRoot(() =>
    createFeedView({
      store: {
        items: () => feedOrder(items()),
        standing: () => "kept",
        hisAct: () => false,
        item: (id) => items().find((item) => item.id === id),
      },
      pace,
      stands,
      pauses: {
        idleSeconds: async () => idle,
        onForegroundMoved: (listener) => {
          moves.add(listener);
          return () => moves.delete(listener);
        },
      },
      clock,
    }),
  );
  view.onEnter((batch: readonly Entered[]) =>
    entered.push(batch.map(({ item, why }) => `${item.id} ${why}`)),
  );
  return {
    view,
    clock,
    entered,
    shown: () => view.items().map((item) => `${item.id} ${item.state}`),
    arrive: (...arriving: FeedItem[]) =>
      setItems((held) => [
        ...held.filter((item) => !arriving.some((a) => a.id === item.id)),
        ...arriving,
      ]),
    stand: setStands,
    idleFor: (seconds: number) => {
      idle = seconds;
    },
    switchWindows: () => {
      for (const move of [...moves]) move({ ours: false });
    },
  };
}

describe("when a thing may enter a surface", () => {
  it("lets needs-you in at once, and holds the rest behind until his next pause, at most twenty seconds", async () => {
    const surface = aSurface();
    surface.arrive(feedItem("routine", 2), feedItem("ask", 3, { state: "needs-you" }));
    expect(surface.entered).toEqual([["ask added"]]);
    expect(surface.shown()).toEqual(["ask needs-you", "there working"]);

    await surface.clock.advance(1_500);
    expect(surface.entered).toHaveLength(1);
    surface.idleFor(2);
    await surface.clock.advance(500);
    expect(surface.entered).toEqual([["ask added"], ["routine added"]]);

    surface.idleFor(0);
    surface.arrive(inState(feedItem("routine", 2), "delivered", 4));
    await surface.clock.advance(100);
    expect(surface.entered).toHaveLength(2);
    surface.switchWindows();
    expect(surface.entered.at(-1)).toEqual(["routine state"]);

    surface.arrive(inState(feedItem("routine", 2), "replied", 5));
    await surface.clock.advance(19_999);
    expect(surface.entered.at(-1)).toEqual(["routine state"]);
    expect(surface.shown()).toContain("routine delivered");
    await surface.clock.advance(1);
    expect(surface.shown()).toContain("routine replied");
  });

  it("lets everything in at once in front, and in batches only at the batch's time", async () => {
    const front = aSurface({ stands: "in-front" });
    front.arrive(feedItem("routine", 2));
    expect(front.entered).toEqual([["routine added"]]);

    const batches = aSurface({ pace: "batches" });
    batches.arrive(feedItem("routine", 2));
    batches.idleFor(30);
    batches.switchWindows();
    await batches.clock.advance(14 * 60_000);
    expect(batches.entered).toEqual([]);
    await batches.clock.advance(60_000);
    expect(batches.entered).toEqual([["routine added"]]);

    const atOnce = aSurface({ pace: "at-once" });
    atOnce.arrive(feedItem("routine", 2));
    expect(atOnce.entered).toEqual([["routine added"]]);
  });

  it("holds every arrival while the pointer is over the surface and for half a second after his input", async () => {
    const surface = aSurface({ stands: "in-front" });
    surface.view.pointer(true);
    surface.arrive(feedItem("ask", 2, { state: "needs-you" }));
    expect(surface.entered).toEqual([]);
    surface.view.pointer(false);
    expect(surface.entered).toEqual([["ask added"]]);

    surface.view.touched();
    surface.arrive(feedItem("routine", 3));
    await surface.clock.advance(499);
    expect(surface.entered).toHaveLength(1);
    await surface.clock.advance(1);
    expect(surface.entered.at(-1)).toEqual(["routine added"]);
  });

  it("gives a stop a second to correct itself, and lets in only where it ended", async () => {
    const surface = aSurface({ stands: "in-front" });
    const working = feedItem("turn", 2);
    surface.arrive(working);
    surface.arrive(inState(working, "stopped", 3));
    await surface.clock.advance(400);
    surface.arrive(inState(working, "replied", 4));
    await surface.clock.advance(600);
    expect(surface.entered).toEqual([["turn added"], ["turn state"]]);
    expect(surface.shown()).toContain("turn replied");
  });
});
