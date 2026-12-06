import { emptyProjection } from "@keywork-app/client";
import type { BotSummary, CreatureSummary, FeedItem, SessionRow } from "@keywork-app/protocol";
import { createRoot, createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedItems } from "../feed/index.ts";
import { feedItem, inState } from "../feed/testing.ts";
import type { SessionStore } from "../shell/session-store.ts";
import { followCompanion } from "./console.ts";
import { createCompanionController, followsNeed } from "./floating.ts";
import type { CompanionHold, CompanionPreferences, CompanionSnapshot } from "./port.ts";
import { changesHandsEveryMs } from "./spot.ts";
import { companionLoop } from "./testing.ts";

const now = Date.parse("2026-12-06T09:00:00.000Z");
const needs = (creature: string, at: number) =>
  inState(feedItem(`${creature}-${at}`, at, { creature, title: "the gate" }), "needs-you", at);

describe("who stands as the companion, from the console's side", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("gives the spot to the creature that needs him and never writes that as his choice", async () => {
    const at = console({ creature: "wren", enabled: true });
    await settled();
    expect(at.standing()).toBe("Wren");

    at.feed([needs("moss", 3)]);
    await settled();
    expect(at.standing()).toBe("Moss");
    expect(at.loop.latest()?.item).toMatchObject({ creature: "moss", title: "Moss · the gate" });
    expect(at.controller.standing()).toBe("moss");
    expect(at.controller.floating()).toBe("wren");
    expect(at.loop.stored()).toMatchObject({ creature: "wren", staysAs: null });

    at.feed([]);
    await settled();
    expect(at.standing()).toBe("Moss");
    at.dispose();
  });

  it("stands as whoever needs him after a restart, else as the creature he last chose", async () => {
    const waiting = console({ creature: "wren", enabled: true }, [needs("moss", 3)]);
    await settled();
    expect(waiting.standing()).toBe("Moss");
    const quiet = console({ creature: "moss", enabled: true });
    await settled();
    expect(quiet.standing()).toBe("Moss");
    waiting.dispose();
    quiet.dispose();
  });

  it("stays as the creature he chose at the companion, whatever needs him and whatever he opens elsewhere", async () => {
    const at = console({ creature: "wren", enabled: true }, [needs("moss", 3)]);
    await settled();
    at.controller.switchTo("wren");
    expect(at.standing()).toBe("Wren");
    expect(at.loop.stored()).toMatchObject({ creature: "wren", staysAs: "wren" });
    expect(at.loop.latest()).toMatchObject({
      staysAs: "wren",
      item: { creature: "moss", title: "Moss · the gate" },
    });

    at.controller.choose("moss");
    at.feed([]);
    expect(at.standing()).toBe("Wren");
    expect(at.controller.floating()).toBe("moss");
    expect(at.loop.stored()).toMatchObject({ creature: "moss", staysAs: "wren" });

    at.controller.chooseNow("moss");
    expect(at.standing()).toBe("Moss");
    expect(at.loop.stored()).toMatchObject({ creature: "moss", staysAs: "moss" });

    at.controller.choose("wren");
    expect(at.standing()).toBe("Moss");
    at.controller.switchTo(followsNeed);
    expect(at.standing()).toBe("Wren");
    expect(at.loop.stored()).toMatchObject({ creature: "wren", staysAs: null });
    expect(at.loop.latest()?.staysAs).toBeUndefined();
    at.dispose();
  });

  it("follows need while the creature it stays as is gone, and keeps what he chose", async () => {
    const at = console({ creature: "wren", staysAs: "ghost", enabled: true }, [needs("moss", 3)]);
    await settled();
    expect(at.standing()).toBe("Moss");
    expect(at.loop.latest()?.staysAs).toBeUndefined();
    expect(at.loop.stored().staysAs).toBe("ghost");
    at.dispose();
  });

  it("keeps the item his bubble shows while he is with the companion, until it is answered, and changes spot and bubble together once he has left", async () => {
    const at = console({ creature: "wren", enabled: true }, [needs("moss", 3)]);
    await settled();
    at.hold({ held: true, item: "moss-3", needsYou: true });
    at.feed([needs("moss", 3), needs("wren", 6)]);
    await vi.advanceTimersByTimeAsync(changesHandsEveryMs);
    expect(at.loop.latest()).toMatchObject({
      creature: { name: "Moss" },
      item: { id: "moss-3", more: 1 },
    });

    const told = at.published.length;
    at.hold({ held: false });
    expect(at.published.slice(told)).toMatchObject([
      { creature: { name: "Wren" }, item: { id: "wren-6", more: 1 } },
    ]);

    at.hold({ held: true, item: "wren-6", needsYou: true });
    at.feed([needs("moss", 3), needs("wren", 6), needs("moss", 9)]);
    expect(at.loop.latest()?.item).toMatchObject({ id: "wren-6", more: 2 });
    at.feed([needs("moss", 3), needs("moss", 9)]);
    expect(at.loop.latest()).toMatchObject({
      creature: { name: "Wren" },
      item: { id: "moss-9", more: 1 },
    });
    at.dispose();
  });

  it("stands the one he pressed until another comes to need him, and says how many more wait", async () => {
    const at = console({ creature: "wren", enabled: true }, [needs("moss", 3)]);
    await settled();
    at.controller.chooseNow("wren");
    await settled();
    expect(at.standing()).toBe("Wren");
    expect(at.loop.stored()).toMatchObject({ creature: "wren", staysAs: null });

    at.feed([needs("moss", 3), needs("wren", 6), needs("moss", 9)]);
    await vi.advanceTimersByTimeAsync(changesHandsEveryMs - 1);
    expect(at.standing()).toBe("Wren");
    await vi.advanceTimersByTimeAsync(1);
    expect(at.standing()).toBe("Moss");
    expect(at.loop.latest()?.item).toMatchObject({ id: "moss-9", more: 2 });
    at.dispose();
  });
});

function console(kept: Partial<CompanionPreferences>, waiting: readonly FeedItem[] = []) {
  return createRoot((dispose) => {
    const loop = companionLoop(kept);
    const controller = createCompanionController();
    const [feed, setFeed] = createSignal<readonly FeedItem[]>(waiting);
    const published: CompanionSnapshot[] = [];
    let hold: (said: CompanionHold) => void = () => undefined;
    const store = {
      state: { summaries: conversations },
      surfaces: { state: { bots } },
      projection: () => emptyProjection,
      open: async () => undefined,
    } as unknown as SessionStore;
    const items = {
      store: { items: feed },
      acts: {},
      view: () => ({ onEnter: () => () => undefined }),
    } as unknown as FeedItems;
    followCompanion({
      controller,
      host: {
        ...loop.host,
        publish: (snapshot) => {
          published.push(snapshot);
          loop.host.publish(snapshot);
        },
        onHeld: (listener) => {
          hold = listener;
          return () => undefined;
        },
      },
      store,
      feed: { subscribe: () => () => undefined },
      items: () => items,
      currentSession: () => undefined,
      approveKey: () => "y",
      openSession: () => undefined,
      say: () => undefined,
      creatures: async () => creatures,
      now: () => now,
    });
    return {
      loop,
      controller,
      feed: setFeed,
      published,
      hold: (said: CompanionHold) => hold(said),
      standing: () => loop.latest()?.creature.name,
      dispose,
    };
  });
}

const creature = (slug: string, name: string): CreatureSummary => ({
  slug,
  name,
  sigil: "◆",
  created: "2026-11-01T09:00:00.000Z",
  skin: "tessera",
  seed: 0,
  workshop: "host",
  models: { strong: "inherit", loop: "inherit", decide: "inherit", vision: "inherit" },
  conversation: `conversation-${slug}`,
  threads: 0,
});

const creatures = [creature("wren", "Wren"), creature("moss", "Moss")];

const bots: BotSummary[] = creatures.map(({ slug }) => ({
  name: slug,
  sigil: "◆",
  source: "project",
  sessions: 1,
}));

const conversations: SessionRow[] = creatures.map(({ slug }) => ({
  id: `conversation-${slug}`,
  title: `with ${slug}`,
  createdAt: "2026-12-06T04:00:00.000Z",
  lastActivityAt: "2026-12-06T08:54:00.000Z",
  messageCount: 3,
  bot: slug,
}));

const settled = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);
