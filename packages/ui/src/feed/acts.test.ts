import "../panes/index.ts";
import type { FeedItem, Seat, Setting } from "@keywork-app/protocol";
import { createRoot, createSignal } from "solid-js";
import { describe, expect, it } from "vitest";
import type { PaneSpec } from "../panes/index.ts";
import type { PaneSpecBase } from "../panes/registry.ts";
import { settingShownBy, settingSpecOf } from "../panes/setting/index.tsx";
import { feedOf } from "../shell/memory-store-testing.ts";
import type { SetPressed, SetTakenIn } from "../shell/pressed-sets.ts";
import { createFeedActs, type HeMoved, type PressedOn, type ShownThing } from "./acts.ts";
import { type FeedPicks, feedPicks, feedTimes, type SecondPress } from "./picks.ts";
import { createFeedStore } from "./store.ts";
import { feedItem, inState, servedFeed } from "./testing.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const pressedAt = { rect: { x: 40, y: 600, width: 320, height: 48 } };
const leftHalf: Seat = { x: 0, y: 0, w: 6, h: 12 };
const rightHalf: Seat = { x: 6, y: 0, w: 6, h: 12 };

function settingOf(id: string, kind: "diff" | "thread", extra: Partial<Setting> = {}): Setting {
  return {
    id,
    creature: "osk",
    sessionId: "session-plan",
    what: { kind, ref: kind === "thread" ? "session-plan" : "plan.md" },
    rung: "unfold",
    why: "",
    at: "2026-12-05T10:00:00.000Z",
    until: "seen",
    state: "live",
    where: "outside",
    origin: "creature",
    ...extra,
  };
}

const delivered = inState(
  feedItem("plan", 1, {
    set: {
      by: "engine",
      out: false,
      things: [
        { setting: null, standing: "planned", kind: "diff", ref: "plan.md", title: "plan.md" },
        { setting: null, standing: "planned", kind: "thread", ref: "session-plan", title: null },
      ],
    },
  }),
  "delivered",
  1,
);

function aDesk(secondPress: SecondPress, { alreadyOut = false } = {}) {
  const settings = [
    settingOf("diff-1", "diff", { weight: "lead" }),
    settingOf("thread-1", "thread", { weight: "support" }),
  ];
  let seq = delivered.seq;
  const withSet = (out: boolean): FeedItem => ({
    ...delivered,
    seq: ++seq,
    set: {
      by: "engine",
      out,
      things: settings.map((setting) => ({
        setting: setting.id,
        standing: out ? "out" : "ready",
        kind: setting.what.kind,
        ref: setting.what.ref,
        title: null,
      })),
    },
  });
  const served = servedFeed([alreadyOut ? withSet(true) : delivered]);
  const client = {
    ...served.client,
    setOutFeedItem: async () => ({ item: withSet(true), settings }),
    takeInFeedItem: async () => ({ item: withSet(false), settings }),
  };
  const [picks] = createSignal<FeedPicks>({ ...feedPicks, secondPress });
  const standing = new Map<string, ShownThing>();
  const setOut: SetPressed<PaneSpecBase>[] = [];
  const takenIn: SetTakenIn<PaneSpecBase>[] = [];
  const broughtForward: string[][] = [];
  const held: string[] = [];
  const movesTo = new Set<(moved: HeMoved) => void>();
  let clockAt = 0;
  const clock = {
    now: () => clockAt,
    setTimeout: () => 0,
    clearTimeout: () => undefined,
  };
  const idOf = (spec: PaneSpecBase): string => settingShownBy(spec as PaneSpec)?.id ?? "";
  if (alreadyOut) {
    for (const setting of settings) {
      const spec = settingSpecOf(setting);
      standing.set(setting.id, { pane: `pane-${setting.id}`, spec, outside: true });
    }
  }
  const acts = createRoot(() => {
    const store = createFeedStore({ client, feed: feedOf() });
    return createFeedActs({
      store,
      picks,
      answering: {
        homeStore: () => {
          throw new Error("nothing is asked here");
        },
        approveKey: () => "y",
        acceptGrants: async () => undefined,
        answerQuestion: async () => undefined,
      },
      setOutSet: async (set) => {
        setOut.push(set);
        for (const spec of set.things) {
          standing.set(idOf(spec), { pane: `pane-${idOf(spec)}`, spec, outside: true });
        }
        return { panes: [], inside: [], arranged: undefined };
      },
      takeInSet: async (set) => {
        takenIn.push(set);
        for (const spec of set.things) standing.delete(idOf(spec));
        return {
          seats: set.things.map((spec) => (idOf(spec) === "diff-1" ? leftHalf : rightHalf)),
        };
      },
      bringSetForward: (set) => {
        broughtForward.push(set.things.map(idOf));
        return set.things.length > 0;
      },
      paneShowing: (id) => standing.get(id),
      paneOfRealm: () => undefined,
      heMoves: (listener) => {
        movesTo.add(listener);
        return () => movesTo.delete(listener);
      },
      holdForAPress: (session) => {
        held.push(`hold ${session}`);
        return () => held.push(`release ${session}`);
      },
      keepOffTheRail: (ids) => {
        held.push(`off the rail ${ids.join(" ")}`);
        return () => undefined;
      },
      clock,
    });
  });
  return {
    acts,
    setOut,
    takenIn,
    broughtForward,
    held,
    standing,
    moveTo: (moved: HeMoved) => {
      for (const listener of [...movesTo]) listener(moved);
    },
    wait: (ms: number) => {
      clockAt += ms;
    },
  };
}

describe("pressing an item", () => {
  it("sets its set out of what he pressed as one act, holding what the session sends meanwhile", async () => {
    const desk = aDesk("take-in");
    await settle();
    expect(await desk.acts.press("plan", pressedAt)).toEqual({ ok: true });

    expect(desk.held).toEqual(["hold session-plan", "release session-plan"]);
    const [act] = desk.setOut;
    expect(act?.from).toEqual(pressedAt);
    expect(act?.things.map((spec) => settingShownBy(spec as PaneSpec)?.id)).toEqual([
      "diff-1",
      "thread-1",
    ]);
    expect(act?.lead).toBe(0);
    expect(act?.session).toBe("session-plan");
    expect(act?.creature).toBe("osk");
  });

  it("takes the set back in on a second press, and undoes that for five seconds to the same seats", async () => {
    const desk = aDesk("take-in");
    await settle();
    await desk.acts.press("plan", pressedAt);
    expect(await desk.acts.press("plan", pressedAt)).toEqual({ ok: true });

    expect(desk.takenIn[0]?.into).toEqual(pressedAt);
    expect(desk.held).toContain("off the rail diff-1 thread-1");
    expect(desk.acts.undoable()?.item).toBe("plan");

    desk.wait(4_999);
    expect(await desk.acts.undoTakeIn()).toEqual({ ok: true });
    expect(desk.setOut[1]?.seats).toEqual([leftHalf, rightHalf]);
    expect(desk.setOut[1]?.from).toEqual(pressedAt);

    await desk.acts.press("plan", pressedAt);
    desk.wait(5_001);
    expect(await desk.acts.undoTakeIn()).toMatchObject({ ok: false });
  });

  it("by where he has been: brings the set forward after he used another window, and takes it in when he has not", async () => {
    const desk = aDesk("by-where-he-has-been");
    await settle();
    const companion: PressedOn = "companion";
    await desk.acts.press("plan", { ...pressedAt, on: companion });

    desk.moveTo({ to: "companion" });
    desk.moveTo({ to: "elsewhere" });
    await desk.acts.press("plan", { ...pressedAt, on: companion });
    expect(desk.broughtForward).toEqual([["diff-1", "thread-1"]]);
    expect(desk.takenIn).toEqual([]);

    desk.moveTo({ to: "companion" });
    await desk.acts.press("plan", { ...pressedAt, on: companion });
    expect(desk.takenIn).toHaveLength(1);
  });

  it("by where he has been: does not count the late word of where he was when he pressed beside the console", async () => {
    const desk = aDesk("by-where-he-has-been");
    await settle();
    const companion: PressedOn = "companion";
    await desk.acts.press("plan", { ...pressedAt, on: companion });
    desk.wait(feedTimes.foregroundSeenWithinMs - 1);
    desk.moveTo({ to: "elsewhere" });
    await desk.acts.press("plan", { ...pressedAt, on: companion });
    expect(desk.broughtForward).toEqual([]);
    expect(desk.takenIn).toHaveLength(1);

    await desk.acts.press("plan", { ...pressedAt, on: companion });
    desk.wait(feedTimes.foregroundSeenWithinMs);
    desk.moveTo({ to: "elsewhere" });
    await desk.acts.press("plan", { ...pressedAt, on: companion });
    expect(desk.broughtForward).toHaveLength(1);
  });

  it("brings forward a set that came out without his press before it takes it in", async () => {
    const desk = aDesk("by-where-he-has-been", { alreadyOut: true });
    await settle();
    await desk.acts.press("plan", pressedAt);
    expect(desk.broughtForward).toHaveLength(1);
    await desk.acts.press("plan", pressedAt);
    expect(desk.takenIn).toHaveLength(1);
    expect(desk.setOut).toEqual([]);
  });

  it("always brings forward under bring-forward, leaving taking in to its own act", async () => {
    const desk = aDesk("bring-forward");
    await settle();
    await desk.acts.press("plan", pressedAt);
    await desk.acts.press("plan", pressedAt);
    await desk.acts.press("plan", pressedAt);
    expect(desk.broughtForward).toHaveLength(2);
    expect(desk.takenIn).toEqual([]);
    expect(await desk.acts.takeIn("plan", pressedAt)).toEqual({ ok: true });
    expect(desk.takenIn).toHaveLength(1);
  });
});
