import { blockScene, firstKit, levelEye, townExtent } from "@keywork-app/habitat/block";
import { noon, sketchTown } from "@keywork-app/habitat/block/testing";
import { describe, expect, it } from "vitest";
import { streetStrip } from "../panes/stead/framing.ts";
import { bandInArt, offsetFor, restingOffset, townScale } from "./fit.ts";
import { smallSteadPicks, smallSteadRows, smallSteadSizes, smallSteadView } from "./picks.ts";

function extentOf(count: number) {
  const world = blockScene(sketchTown(count), {
    kit: firstKit,
    appearance: "day",
    now: noon,
  }).world;
  return townExtent(world, smallSteadPicks.eye, { orbit: true, tight: 0 });
}

describe("how large the town is drawn in the panel", () => {
  it("opens at street level and uses the shared whole grid and pans only when needed", () => {
    expect(smallSteadPicks.eye).toBe(levelEye);
    const extent = extentOf(3);
    const rows = smallSteadRows;
    const below = rows.above + rows.countRoom + rows.atRest * (rows.height + rows.gap);
    let drawnWhole = 0;
    for (const [size, { width, height }] of Object.entries(smallSteadSizes)) {
      for (const dpr of [1, 1.25, 2]) {
        const fit = streetStrip({ extent, width, height: height - below, dpr });
        expect(fit.extent.slab).toBe(18);
        expect(fit.extent.tall - fit.extent.slab).toBe(extent.tall - extent.slab);
        const { scale, whole } = townScale(fit);
        const stepsUp = dpr === 2 && size === "large";
        expect(scale).toBe(stepsUp ? 3 : 2);
        expect(whole).toBe(dpr === 2 && size === "middle");
        expect(Number.isInteger(scale)).toBe(true);
        const across = fit.extent.width - 4;
        expect(whole).toBe(
          scale * across <= fit.width * dpr && scale * fit.extent.tall <= fit.height * dpr,
        );
        if (!whole) continue;
        drawnWhole += 1;
        const band = bandInArt(fit, scale);
        expect(band.across).toBeGreaterThanOrEqual(across);
        expect(band.down).toBeGreaterThanOrEqual(fit.extent.height - 1e-6);
        const rest = restingOffset(fit, scale);
        expect(rest.x).toBe(0);
        expect(
          Math.abs((band.down + fit.extent.tall) / 2 + rest.y - (band.down - 1)) * scale,
        ).toBeLessThanOrEqual(0.5);
      }
    }
    expect(drawnWhole).toBe(1);
  });

  it("keeps the street readable and pans an oversized town at each display density", () => {
    for (const [dpr, scale] of [
      [1, 2],
      [1.25, 2],
      [2, 2],
    ] as const) {
      const fit = streetStrip({ extent: extentOf(9), width: 360, height: 150, dpr });
      expect(townScale(fit)).toEqual({ scale, whole: false });
    }
  });
});

describe("where the town stands in the panel when only part shows", () => {
  const fit = streetStrip({ extent: extentOf(9), width: 120, height: 150, dpr: 2 });
  const { extent } = fit;
  const band = bandInArt(fit, 2);
  const rest = restingOffset(fit, 2);

  it("keeps town on both sides of the band however far it is turned across", () => {
    const spare = (extent.width - 4 - band.across) / 2;
    expect(offsetFor(fit, 2, rest, { x: 10_000, y: 0 }).x).toBe(spare);
    expect(offsetFor(fit, 2, rest, { x: -10_000, y: 0 }).x).toBe(-spare);
    expect(offsetFor({ ...fit, width: 600 }, 2, rest, { x: 50, y: 0 }).x).toBe(0);
  });

  it("rests with its lowest place just above the foot of the band, or its ground's edge there before the places are known", () => {
    const groundEdge = band.down / 2 + extent.tall / 2 - extent.slab + rest.y;
    expect(groundEdge).toBeCloseTo(band.down - smallSteadView.slabShown);
    const lowest = 60;
    const onPlaces = restingOffset(fit, 2, lowest);
    expect(band.down / 2 + lowest + onPlaces.y).toBeCloseTo(band.down - smallSteadView.roomBelow);
  });

  it("turns down to show what is above, no further than the town's top, and never up past its rest", () => {
    expect(offsetFor(fit, 2, rest, { x: 0, y: -50 }).y).toBe(rest.y);
    const lowered = offsetFor(fit, 2, rest, { x: 0, y: 10_000 });
    expect(band.down / 2 - extent.tall / 2 + lowered.y).toBeCloseTo(0);
  });
});
