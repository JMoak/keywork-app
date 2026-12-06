import { describe, expect, it } from "vitest";
import { layoutKeyOf } from "../companion/placement.ts";
import { firstPlace, inThePlaceOf, letGo, resizedInPlace } from "./placement.ts";

const wide = {
  id: 1,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
  scaleFactor: 1.25,
};
const beside = {
  id: 2,
  bounds: { x: 1920, y: 0, width: 1280, height: 1024 },
  workArea: { x: 1920, y: 0, width: 1280, height: 984 },
  scaleFactor: 1,
};
const panel = { width: 360, height: 260 };

describe("where the small stead stands", () => {
  it("first stands at the foot of the right side of the work area under the pointer", () => {
    expect(firstPlace({}, [wide, beside], panel, { x: 2400, y: 300 })).toEqual({
      x: 1920 + 1280 - 360 - 16,
      y: 984 - 260 - 16,
      ...panel,
    });
  });

  it("snaps to the edge it is let go near, and stands there again on the same displays", () => {
    const near = { x: 600, y: 1032 - 260 - 10, ...panel };
    const settled = letGo(near, [wide, beside]);
    expect(settled.bounds).toEqual({ x: 600, y: 1032 - 260, ...panel });
    expect(settled.position.layoutKey).toBe(layoutKeyOf([wide, beside]));
    const positions = { [settled.position.layoutKey]: settled.position };
    expect(firstPlace(positions, [wide, beside], panel, undefined)).toEqual(settled.bounds);
    expect(firstPlace(positions, [beside], panel, undefined).x).toBeGreaterThanOrEqual(1920);
  });

  it("keeps its foot and its nearer side when it grows, and never leaves the work area", () => {
    const atTheRight = { x: 1920 - 360 - 16, y: 1032 - 260 - 16, ...panel };
    const longer = resizedInPlace(atTheRight, { width: 360, height: 350 }, [wide]);
    expect(longer.y + longer.height).toBe(atTheRight.y + atTheRight.height);
    const larger = resizedInPlace(atTheRight, { width: 480, height: 347 }, [wide]);
    expect(larger.x + larger.width).toBe(atTheRight.x + atTheRight.width);
    const atTheLeft = { x: 0, y: 40, ...panel };
    const grown = resizedInPlace(atTheLeft, { width: 480, height: 347 }, [wide]);
    expect(grown).toEqual({ x: 0, y: 0, width: 480, height: 347 });
  });

  it("takes the companion's place, meeting the corner of its window nearest the work area's", () => {
    const companion = { x: 1920 - 220 - 16, y: 1032 - 200 - 16, width: 220, height: 200 };
    const taken = inThePlaceOf(companion, panel, [wide]);
    expect(taken.x + taken.width).toBe(companion.x + companion.width);
    expect(taken.y + taken.height).toBe(companion.y + companion.height);
    const upLeft = inThePlaceOf({ x: 4, y: 4, width: 220, height: 200 }, panel, [wide]);
    expect(upLeft).toEqual({ x: 4, y: 4, ...panel });
  });
});
