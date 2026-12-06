import { blockScene, firstKit, raisedEye, townExtent } from "@keywork-app/habitat/block";
import { noon, sketchTown } from "@keywork-app/habitat/block/testing";
import { describe, expect, it } from "vitest";
import { bandInArt, offsetFor, restingOffset, townScale } from "./fit.ts";
import { smallSteadView } from "./picks.ts";

const world = blockScene(sketchTown(3), { kit: firstKit, appearance: "day", now: noon }).world;
const extent = townExtent(world, raisedEye, { tight: 0 });

describe("how large the town is drawn in the panel", () => {
  it("is drawn whole at the largest whole number of device pixels per art unit, when that is at least one art unit to a unit of layout", () => {
    expect(townScale({ extent, width: 480, height: 250, dpr: 2 })).toEqual({
      scale: 2,
      whole: true,
    });
    expect(townScale({ extent, width: 960, height: 500, dpr: 2 })).toEqual({
      scale: 4,
      whole: true,
    });
  });

  it("never goes below one art unit to a unit of layout: there it shows part of the town", () => {
    expect(townScale({ extent, width: 360, height: 150, dpr: 2 })).toEqual({
      scale: 2,
      whole: false,
    });
    expect(townScale({ extent, width: 360, height: 150, dpr: 1 })).toEqual({
      scale: 1,
      whole: false,
    });
    expect(townScale({ extent, width: 360, height: 150, dpr: 1.25 }).scale).toBe(2);
  });
});

describe("where the town stands in the panel when only part shows", () => {
  const fit = { extent, width: 120, height: 150, dpr: 2 };
  const band = bandInArt(fit, 2);
  const rest = restingOffset(fit, 2);

  it("keeps town on both sides of the band however far it is turned across", () => {
    const spare = (extent.width - band.across) / 2;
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
