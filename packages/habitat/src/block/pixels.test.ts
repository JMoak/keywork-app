import { describe, expect, it } from "vitest";
import { atRest, levelEye, quarterTurn, raisedEye, restCamera } from "./camera.ts";
import { drawList, viewOf } from "./draw-list.ts";
import { firstKit, kits } from "./kits/index.ts";
import { deviceMatrix } from "./raster.ts";
import { blockScene } from "./scene.ts";
import { noon, sketchPartnerships, sketchTown } from "./testing.ts";

describe("whole pixels at rest", () => {
  it("lands every art pixel on whole device pixels at every quarter turn, level and raised", () => {
    for (const kit of kits) {
      for (const count of [1, 2, 5, 9, 16, 30]) {
        const world = blockScene(sketchTown(count), {
          kit,
          appearance: "night",
          now: noon,
          partnerships: sketchPartnerships(count),
        }).world;
        for (const quarter of [0, 1, 2, 3, 4, -1, 7]) {
          for (const eye of [levelEye, raisedEye]) {
            for (const [width, height] of [
              [1008, 580],
              [641, 397],
              [1920, 1080],
            ] as const) {
              const view = viewOf(world, width, height, eye);
              const list = drawList(world, restCamera(quarter, eye), view, 12_345);
              expect(list.atRest).toBe(true);
              const off = list.quads.filter(
                (quad) => !deviceMatrix(quad, view.scale, true).every(Number.isInteger),
              );
              const stretched = list.quads.filter((quad) => {
                if (!quad.figure) return !quad.matrix.slice(0, 4).every(Number.isInteger);
                const [a, b, c, d] = deviceMatrix(quad, view.scale, true);
                return (
                  a !== Math.max(1, Math.floor(view.scale / 2)) || a !== d || b !== 0 || c !== 0
                );
              });
              expect(off.length + stretched.length, `${kit.id} ${count} q${quarter} k${eye}`).toBe(
                0,
              );
            }
          }
        }
      }
    }
  }, 60_000);

  it("snaps requested zooms and offsets to device pixels and keeps every source pixel square", () => {
    const world = blockScene(sketchTown(3), {
      kit: firstKit,
      appearance: "night",
      now: noon,
    }).world;
    for (const requested of [0.77, 1.5, 2.99, 3, 3.776, 4.99, 5]) {
      const view = viewOf(world, 1440, 900, raisedEye, {
        scale: requested,
        orbit: true,
        offset: { x: -17.93, y: 15.73 },
      });
      const { scale } = view;
      expect(scale).toBe(Math.max(2, Math.floor(requested)));
      expect((view.offset?.x ?? NaN) * scale).toBeCloseTo(Math.round(-17.93 * scale));
      expect((view.offset?.y ?? NaN) * scale).toBeCloseTo(Math.round(15.73 * scale));
      const list = drawList(world, { angle: quarterTurn / 3, eye: raisedEye }, view);
      const bodies = list.quads.filter(
        (q) => q.hit?.target.kind === "creature" && "texture" in q.paint,
      );
      expect(bodies.length).toBeGreaterThanOrEqual(3);
      for (const q of bodies) {
        const [a, b, c, d, x, y] = deviceMatrix(q, scale, list.atRest);
        const pixel = Math.max(1, Math.floor(scale / 2));
        expect([a, b, c, d]).toEqual([pixel, 0, 0, pixel]);
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        expect(q.matrix[0] * scale).toBeCloseTo(pixel);
        expect(q.matrix[3] * scale).toBeCloseTo(pixel);
      }
    }
  });

  it("knows a camera between rest positions, or resting on a corner, is not at rest", () => {
    expect(atRest({ angle: quarterTurn * 0.5, eye: raisedEye })).toBe(false);
    expect(atRest(restCamera(1, raisedEye, true))).toBe(false);
    expect(atRest({ angle: quarterTurn, eye: raisedEye * 0.5 })).toBe(false);
    expect(atRest({ angle: quarterTurn * 3 + 1e-9, eye: levelEye })).toBe(true);
  });
});
