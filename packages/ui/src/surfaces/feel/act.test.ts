import { type MotionPrefs, mulberry32 } from "@keywork-app/habitat";
import { type ArrangementRelation, moods } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import type { ActPart, Desk, ScreenRect, SurfaceShow } from "../port.ts";
import { composedAct, landsAt, restsAt, type Scene } from "./act.ts";
import { type Beat, beatsFor, fittedWithin, groupsIn, type Seated } from "./beats.ts";
import { manners, patternFor, type Said, timing, travelMs } from "./manner.ts";
import { plainSignature } from "./signature.ts";

type Mood = (typeof moods)[number];

const workArea: ScreenRect = { x: 0, y: 0, width: 1920, height: 1032 };
const desk: Desk = {
  console: { x: 12, y: 12, width: 504, height: 1008 },
  consoleMaximized: false,
  workArea,
  displays: [{ bounds: workArea, workArea, scaleFactor: 2 }],
  cursor: { x: 0, y: 0 },
};
const moving: MotionPrefs = { reducedMotion: false, tier: "interact" };
const counts = [2, 12, 16] as const;
const relations: readonly (ArrangementRelation | undefined)[] = [
  "tasks",
  "sequence",
  "alternatives",
  "notes",
  undefined,
];

function seatsFor(count: number): Seated[] {
  const columns = 4;
  return Array.from({ length: count }, (_, at) => ({
    id: `pane-${at}`,
    seat: {
      x: 528 + (at % columns) * 345,
      y: 12 + Math.floor(at / columns) * 252,
      width: 333,
      height: 240,
    },
  }));
}

function showOf({ id, seat }: Seated): SurfaceShow {
  return {
    id,
    bounds: seat,
    origin: "creature",
    focus: false,
    follows: true,
    backdrop: "backdrop",
    title: id,
  };
}

function sceneOf(mood: Mood, over: Partial<Scene>): Scene {
  return {
    desk,
    craft: { wholeActs: true, scaled: true },
    prefs: moving,
    mood,
    level: manners[mood].level,
    signature: plainSignature,
    random: mulberry32(7),
    ...over,
  };
}

function arriving(count: number, mood: Mood, said: Said, lead?: string): Scene {
  const entering = seatsFor(count).map((pane) => ({
    show: showOf(pane),
    origin: "nowhere" as const,
  }));
  return sceneOf(mood, { said, lead, entering });
}

function reseated(count: number, mood: Mood, said: Said, lead?: string): Scene {
  const seats = seatsFor(count);
  const fromTheFarEnd = (at: number): ScreenRect => seats[count - 1 - at]?.seat ?? workArea;
  const reseating = seats.map(({ id, seat }, at) => ({ id, from: fromTheFarEnd(at), to: seat }));
  return sceneOf(mood, { said, lead, moving: reseating });
}

function startsByGroup(beats: readonly Beat[]): number[][] {
  const groups = new Map<number, number[]>();
  for (const { group, atMs } of beats) groups.set(group, [...(groups.get(group) ?? []), atMs]);
  return [...groups.values()].map((starts) => starts.toSorted((one, other) => one - other));
}

function widestGap(starts: readonly number[]): number {
  return Math.max(0, ...starts.slice(1).map((start, at) => start - (starts[at] ?? 0)));
}

function broughtFrom(px: number, count: number, mood: Mood, said: Said): Scene {
  const brought = seatsFor(count).map(({ id, seat }) => ({
    id,
    from: { ...seat, y: seat.y + px },
    to: seat,
  }));
  return sceneOf(mood, { said, moving: brought });
}

function allowedFor(mood: Mood, relation: ArrangementRelation | undefined): number {
  if (mood === "calm" || mood === "tentative") return 800;
  const allAtOnce = mood === "urgent" || mood === "decisive";
  return relation === "tasks" && !allAtOnce ? 650 : 500;
}

function allAtRestWithin(parts: readonly ActPart[]): number {
  return Math.max(...parts.map(restsAt)) - Math.min(...parts.map((part) => part.atMs));
}

describe("the timing every pattern keeps", () => {
  it("starts windows of one group at most 20 ms apart, with two, twelve and sixteen", () => {
    for (const count of counts) {
      for (const mood of moods) {
        for (const relation of relations) {
          for (const led of [false, true]) {
            const seated = seatsFor(count);
            const lead = led ? "pane-0" : undefined;
            const groups = groupsIn(patternFor({ relation, led }), seated, {
              lead,
              comesFrom: { x: 264, y: 516 },
              signature: plainSignature,
            });
            const beats = beatsFor(groups, manners[mood], { lead, random: mulberry32(count) });
            expect(beats.map((beat) => beat.id).toSorted()).toEqual(
              seated.map((pane) => pane.id).toSorted(),
            );
            for (const starts of startsByGroup(fittedWithin(beats, () => 300))) {
              expect([count, mood, relation, led, widestGap(starts) <= timing.apartMs]).toEqual([
                count,
                mood,
                relation,
                led,
                true,
              ]);
            }
          }
        }
      }
    }
  });

  it("has everything at rest within 500 ms of the first start, or 650 by task, or 800 when slow on purpose", () => {
    for (const count of counts) {
      for (const mood of moods) {
        for (const relation of relations) {
          for (const scene of [
            arriving(count, mood, { relation, led: false }),
            arriving(count, mood, { relation, led: true }, "pane-0"),
            reseated(count, mood, { relation, led: false }),
            reseated(count, mood, { relation, led: true }, "pane-0"),
          ]) {
            const { act, endsAtMs } = composedAct(scene);
            const within = allAtRestWithin(act.parts) <= allowedFor(mood, relation);
            expect([count, mood, relation, within]).toEqual([count, mood, relation, true]);
            expect(Math.min(...act.parts.map((part) => part.atMs))).toBe(0);
            expect(endsAtMs).toBeLessThanOrEqual(allowedFor(mood, relation));
          }
        }
      }
    }
  });

  it("shrinks the gaps to fit and never pushes the end out, keeping the order", () => {
    const far = composedAct(broughtFrom(2600, 16, "brisk", { relation: "sequence", led: false }));
    const near = composedAct(broughtFrom(40, 16, "brisk", { relation: "sequence", led: false }));
    const startsOf = (parts: readonly ActPart[]): number[] => parts.map((part) => part.atMs);
    expect(allAtRestWithin(far.act.parts)).toBeLessThanOrEqual(500);
    expect(Math.max(...startsOf(near.act.parts))).toBe(160);
    expect(Math.max(...startsOf(far.act.parts))).toBeLessThan(160);
    expect(far.act.parts.map((part) => part.id)).toEqual(near.act.parts.map((part) => part.id));
    expect(new Set(startsOf(far.act.parts)).size).toBeGreaterThan(1);
  });

  it("keeps a beat of at least 100 ms between tasks, a pop there taking 240 ms, inside 650 ms", () => {
    const byTask = composedAct(arriving(12, "brisk", { relation: "tasks", led: false }));
    const beats = [...new Set(byTask.act.parts.map((part) => part.atMs))];
    const gaps = beats.slice(1).map((start, at) => start - (beats[at] ?? 0));
    expect(beats).toHaveLength(4);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(100);
    expect(new Set(byTask.act.parts.map((part) => part.spring.durationMs))).toEqual(new Set([240]));
    expect(allAtRestWithin(byTask.act.parts)).toBeLessThanOrEqual(650);
    expect(allAtRestWithin(byTask.act.parts)).toBeGreaterThan(500);
    const eager = composedAct(arriving(12, "eager", { relation: "tasks", led: false }));
    expect([...new Set(eager.act.parts.map((part) => part.atMs))]).toEqual([0, 100, 200, 300]);
    const alone = composedAct(arriving(12, "brisk", { led: false }));
    expect(new Set(alone.act.parts.map((part) => part.spring.durationMs))).toEqual(new Set([300]));
  });

  it("gives calm and tentative the time their travel takes, to 800 ms, cutting only the gaps", () => {
    for (const [mood, travel] of [
      ["calm", 1.5],
      ["tentative", 1.3],
    ] as const) {
      const scene = reseated(16, mood, { relation: "sequence", led: false });
      const { parts } = composedAct(scene).act;
      const asked = new Map(
        (scene.moving ?? []).map(({ id, from, to }) => [
          id,
          Math.round(travelMs(Math.hypot(to.x - from.x, to.y - from.y)) * travel),
        ]),
      );
      expect(parts).toHaveLength(16);
      for (const part of parts) {
        expect([part.id, landsAt(part) - part.atMs]).toEqual([part.id, asked.get(part.id)]);
      }
      expect(allAtRestWithin(parts)).toBeGreaterThan(500);
      expect(allAtRestWithin(parts)).toBeLessThanOrEqual(800);
    }
  });

  it("stops a tentative window short of its seat in one part, then lets it finish", () => {
    const scene = reseated(2, "tentative", { relation: "sequence", led: false });
    const [mover] = scene.moving ?? [];
    const { parts } = composedAct(scene).act;
    const part = parts.find((each) => each.id === mover?.id);
    const short = (from: number, to: number): number => Math.round(from + (to - from) * 0.86);
    expect(parts).toHaveLength(2);
    expect(part?.to).toEqual(mover?.to);
    expect(part?.via?.at.x).toBe(short(mover?.from.x ?? 0, mover?.to.x ?? 0));
    expect(part?.via?.thenMs).toBeGreaterThan(part?.spring.durationMs ?? 0);
  });

  it("sets three tasks off a beat apart, at 0, 120 and 240 ms, each task together", () => {
    const board = seatsFor(12).map(({ id, seat }, at) => {
      const to = { ...seat, x: 528 + Math.floor(at / 4) * 460, y: 12 + (at % 4) * 252 };
      return { id, from: { ...to, y: to.y + 40 }, to };
    });
    const scene = sceneOf("brisk", { said: { relation: "tasks", led: false }, moving: board });
    const starts = composedAct(scene).act.parts.map((part) => part.atMs);
    expect([...new Set(starts)]).toEqual([0, 120, 240]);
    expect(starts.filter((start) => start === 120)).toHaveLength(4);
  });

  it("lets the lead go first in a ripple, with twelve started inside 160 ms", () => {
    const scene = arriving(12, "brisk", { shape: "lead-and-cards", led: true }, "pane-5");
    const { parts } = composedAct(scene).act;
    expect(parts[0]?.id).toBe("pane-5");
    expect(Math.max(...parts.map((part) => part.atMs))).toBeLessThanOrEqual(160);
  });

  it("brings an urgent set at once with the lead 40 ms ahead", () => {
    const scene = arriving(12, "urgent", { led: true }, "pane-3");
    const starts = new Map(composedAct(scene).act.parts.map((part) => [part.id, part.atMs]));
    expect(starts.get("pane-3")).toBe(0);
    expect(new Set([...starts].filter(([id]) => id !== "pane-3").map(([, at]) => at))).toEqual(
      new Set([40]),
    );
  });
});

describe("the console in the act", () => {
  const home: ScreenRect = { x: 400, y: 100, width: 1100, height: 800 };
  const aside: ScreenRect = desk.console;

  it("steps aside as its panes set off, on a spring that never overshoots", () => {
    const scene = {
      ...arriving(4, "playful", { led: false }),
      console: stepped(home, aside, "aside"),
    };
    const { act, endsAtMs } = composedAct(scene);
    expect(act.console?.atMs).toBe(0);
    expect(act.console?.spring.bounce).toBe(0);
    expect(act.console?.to).toEqual(aside);
    expect(endsAtMs).toBeGreaterThanOrEqual(
      act.console === undefined ? Infinity : landsAt(act.console),
    );
  });

  it("goes home only once its last pane has nearly gone, and leaves them from where it stood", () => {
    const leaving = seatsFor(3).map(({ id, seat }) => ({
      id,
      from: seat,
      origin: "console" as const,
    }));
    const { act } = composedAct(
      sceneOf("brisk", { leaving, console: stepped(aside, home, "home") }),
    );
    const lastSetsOff = Math.max(...act.parts.map((part) => part.atMs));
    expect(act.console?.atMs).toBeGreaterThan(lastSetsOff);
    expect(act.console?.atMs).toBeLessThan(Math.max(...act.parts.map(landsAt)));
    expect(
      act.parts.every((part) => part.to.x >= aside.x && part.to.x <= aside.x + aside.width),
    ).toBe(true);
  });
});

describe("a set the keeper pressed", () => {
  const item: ScreenRect = { x: 1560, y: 860, width: 320, height: 56 };

  it("unfolds out of what he pressed, every window of it, in the mood given", () => {
    const entering = seatsFor(3).map((pane) => ({
      show: showOf(pane),
      origin: "pressed" as const,
      from: item,
    }));
    const { act } = composedAct(sceneOf("eager", { entering }));
    for (const part of act.parts) {
      expect(part.entering?.how).toMatchObject({ style: "unfold", from: item, bounce: 0.15 });
    }
  });

  it("folds back into it as one act, all gone within half a second", () => {
    const leaving = seatsFor(3).map(({ id, seat }) => ({
      id,
      from: seat,
      origin: "pressed" as const,
      into: item,
    }));
    const { act } = composedAct(sceneOf("brisk", { leaving }));
    for (const part of act.parts) {
      expect(part.leaving?.style).toBe("fold");
      expect(part.to).toEqual(item);
    }
    expect(Math.max(...act.parts.map(landsAt))).toBeLessThanOrEqual(timing.restWithinMs);
  });
});

function stepped(from: ScreenRect, to: ScreenRect, going: "aside" | "home") {
  return { from, to, maximized: false, going };
}
