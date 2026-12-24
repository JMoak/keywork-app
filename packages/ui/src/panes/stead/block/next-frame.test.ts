import { creatureReading } from "@keywork-app/habitat";
import {
  type BlockWorld,
  blockScene,
  type DrawList,
  drawList,
  firstKit,
  frameIndex,
  type Quad,
  raisedEye,
  restCamera,
  squareOn,
  tickMs,
} from "@keywork-app/habitat/block";
import { noon, sketchTown, slugOf } from "@keywork-app/habitat/block/testing";
import { describe, expect, it } from "vitest";
import { ambientMs, ambientOf, nextDrawnChange, strideMs } from "./next-frame.ts";
import { createPacing, feetOf, popStep } from "./paced.ts";

const slug = slugOf(0);

function idleTown(): BlockWorld {
  const town = sketchTown(1);
  const reading = creatureReading(town, slug, noon);
  return blockScene(
    { ...town, mills: {}, threads: {} },
    {
      kit: firstKit,
      appearance: "day",
      now: noon,
      readings: { [slug]: { ...reading, state: "idle", carrier: undefined } },
      lastActivity: { [slug]: noon },
    },
  ).world;
}

describe("when the town next changes", () => {
  it("a settled town reports no frame due", () => {
    const town = idleTown();
    const member = town.cast[0];
    if (!member) throw new Error("Missing resident");
    const standing = new Map([[slug, { x: 0, z: 0, heading: 0 }]]);
    const tick = Math.floor(noon / tickMs);
    const settled: BlockWorld = { ...town, cells: [], walkers: [], transfers: [] };
    // Its resident holds a cued frame: only its own life can say when that changes.
    const held = {
      ...settled,
      cast: [{ ...member, cue: { pose: "idle" as const, from: noon, until: noon + 1, index: 8 } }],
    };
    expect(nextDrawnChange(held, standing, squareOn, noon, tick)).toBeUndefined();
    expect(
      nextDrawnChange({ ...settled, cast: [] }, standing, squareOn, noon, tick),
    ).toBeUndefined();
  });

  it("is the next tick that draws a different frame of anything animated, and each cue's edges", () => {
    const town = idleTown();
    const standing = new Map([[slug, { x: 0, z: 0, heading: 0 }]]);
    const tick = Math.floor(noon / tickMs);
    const due = nextDrawnChange(town, standing, squareOn, noon, tick);
    // The scan agrees with drawing each animated sprite tick by tick.
    let soonest = Number.POSITIVE_INFINITY;
    for (const cell of town.cells)
      for (const item of cell.items)
        for (const part of [...item.parts, ...(item.crown ?? []).map((c) => c.part)]) {
          if (!("sprite" in part) || !part.sprite.ambient || part.sprite.sequence.length < 2)
            continue;
          const shown = part.sprite.frames[frameIndex(part.sprite, tick)];
          for (let k = 1; k <= part.sprite.sequence.length; k++)
            if (part.sprite.frames[frameIndex(part.sprite, tick + k)] !== shown) {
              soonest = Math.min(soonest, (tick + k) * tickMs);
              break;
            }
        }
    if (Number.isFinite(soonest)) expect(due).toBeLessThanOrEqual(soonest);
    const member = town.cast[0];
    if (!member) throw new Error("Missing resident");
    const cued = {
      ...town,
      cells: [],
      cast: [
        { ...member, cue: { pose: "celebrate" as const, from: noon + 300, until: noon + 3300 } },
      ],
    };
    expect(nextDrawnChange(cued, standing, squareOn, noon, tick)).toBe(noon + 300);
    // A delivery on its way is drawn each stride.
    const walking = { ...cued, cast: [], walkers: town.walkers };
    if (walking.walkers.length)
      expect(nextDrawnChange(walking, standing, squareOn, noon, tick)).toBe(noon + strideMs);
  });
});

describe("the ambient art's own rate", () => {
  // A town of one mill: eight frames, each its own picture.
  function millTown(): BlockWorld {
    const town = idleTown();
    const frames = Array.from({ length: 8 }, (_, i) => ({ key: `mill-${i}` }));
    const sprite = { x: 0, y: 0, z: 0, left: 0, top: 0, frames, phase: 0, rest: 0, ambient: true };
    const mill = {
      what: "mill",
      x: 0,
      z: 0,
      parts: [{ sprite: { ...sprite, sequence: [0, 1, 2, 3, 4, 5, 6, 7] } }],
    };
    const cell = { cx: 0, cz: 0, land: true, fog: 0, ground: [], items: [mill] };
    return {
      ...town,
      cast: [],
      walkers: [],
      transfers: [],
      cells: [cell],
    } as unknown as BlockWorld;
  }

  it("steps four times a second in front and twice behind, from its own clock", () => {
    const town = millTown();
    const standing = new Map();
    const now = noon + 10;
    const tick = Math.floor(now / tickMs);
    const front = ambientOf(now, true);
    const behind = ambientOf(now, false);
    expect(front.ms).toBe(ambientMs.active);
    expect(behind.ms).toBe(ambientMs.behind);
    expect(nextDrawnChange(town, standing, squareOn, now, tick, front)).toBe(
      (front.tick + 1) * ambientMs.active,
    );
    expect(nextDrawnChange(town, standing, squareOn, now, tick, behind)).toBe(
      (behind.tick + 1) * ambientMs.behind,
    );
    // Without its own rate it keeps the town's tick, as it always has.
    expect(nextDrawnChange(town, standing, squareOn, now, tick)).toBe((tick + 1) * tickMs);
  });

  it("draws the mill by its own tick while a creature's clip keeps the town's", () => {
    const town = idleTown();
    const mill = millTown().cells[0]?.items ?? [];
    const cells = town.cells.map((cell, i) =>
      i ? cell : { ...cell, items: [...cell.items, ...mill] },
    );
    const world = { ...town, cells, walkers: [], transfers: [] };
    const view = { scale: 2, width: 200, height: 200, depth: 40, slab: 10 };
    const tick = 40;
    const frameOf = (list: DrawList, key: string) =>
      list.quads.some((q) => "texture" in q.paint && q.paint.texture.key === key);
    const camera = restCamera(0, raisedEye);
    const slow = drawList(world, camera, view, tick, 0, { ambient: 3 });
    expect(frameOf(slow, "mill-3")).toBe(true);
    const plain = drawList(world, camera, view, tick, 0);
    expect(frameOf(plain, `mill-${tick % 8}`)).toBe(true);
    // The creature is drawn alike either way: its own frames follow the town's tick.
    const figures = (list: DrawList) =>
      list.quads
        .filter((q) => q.figure)
        .map((q) => ("texture" in q.paint ? q.paint.texture.key : ""));
    expect(figures(slow).length).toBeGreaterThan(0);
    expect(figures(slow)).toEqual(figures(plain));
  });
});

function figureAt(x: number, y: number): DrawList {
  const quad = {
    figure: true,
    matrix: [0.5, 0, 0, 0.5, x - 5, y - 20] as const,
    width: 20,
    height: 40,
    paint: { fill: "ink" },
    hit: { target: { kind: "creature", creature: slug } },
  } as unknown as Quad;
  return { quads: [quad] } as unknown as DrawList;
}

describe("walk pacing", () => {
  it("eases the porch step so no frame moves the figure more than a stride", () => {
    const pacing = createPacing();
    // A walk of 6 view px a stride, with one 40 px jump where the road steps up to the porch.
    const raw = [0, 6, 12, 52, 58, 64, 70, 76, 82, 88];
    let previous: number | undefined;
    for (const [i, x] of raw.entries()) {
      const at = noon + i * strideMs;
      const list = figureAt(x, 100);
      const { offsets } = pacing.at(list, "camera", at);
      const drawn = x + (offsets.get(slug)?.x ?? 0);
      if (previous !== undefined) expect(Math.abs(drawn - previous)).toBeLessThanOrEqual(popStep);
      previous = drawn;
    }
    // By the end it stands where the town puts it.
    expect(previous).toBe(88);
  });

  it("eases a walk drawn ahead the same when an earlier moment is asked again", () => {
    // The porch step drawn in order, then drawn ahead from the step's first stride and asked
    // again from there, as a wake makes the reader do.
    const raw = [0, 6, 12, 52, 58, 64, 70, 76, 82, 88];
    const drawn = (pacing: ReturnType<typeof createPacing>, i: number) =>
      (raw[i] ?? 0) +
      (pacing.at(figureAt(raw[i] ?? 0, 100), "camera", noon + i * strideMs).offsets.get(slug)?.x ??
        0);
    const inOrder = createPacing();
    const wanted = raw.map((_, i) => drawn(inOrder, i));
    const ahead = createPacing();
    for (const i of [0, 1, 2, 3, 4]) drawn(ahead, i);
    for (const i of [5, 6, 7, 8]) drawn(ahead, i);
    // The window held the picture at stride 4 when the wake came: stride 5 is asked again.
    expect([5, 6, 7, 8, 9].map((i) => drawn(ahead, i))).toEqual(wanted.slice(5));
    // Asked again from before the jump, it is eased as it was drawn the first time.
    const again = createPacing();
    for (const i of [0, 1, 2, 3, 4, 5, 6]) drawn(again, i);
    expect([3, 4, 5, 6, 7].map((i) => drawn(again, i))).toEqual(wanted.slice(3, 8));
  });

  it("leaves ordinary steps, a new camera and a long-unseen figure as drawn", () => {
    const pacing = createPacing();
    pacing.at(figureAt(0, 100), "camera", noon);
    expect(pacing.at(figureAt(12, 100), "camera", noon + strideMs).offsets.size).toBe(0);
    expect(pacing.at(figureAt(60, 100), "turned", noon + 2 * strideMs).offsets.size).toBe(0);
    expect(pacing.at(figureAt(100, 100), "turned", noon + 20 * strideMs).offsets.size).toBe(0);
    expect([...feetOf(figureAt(10, 100)).values()]).toEqual([[10, 100]]);
  });
});
