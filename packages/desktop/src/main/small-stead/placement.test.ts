import { describe, expect, it } from "vitest";
import { layoutKeyOf } from "../companion/placement.ts";
import {
  firstPlace,
  inThePlaceOf,
  letGo,
  nativeFeedBounds,
  nativeResultBounds,
  resizedInPlace,
  roomForBoth,
} from "./placement.ts";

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

describe("the native result window", () => {
  it("uses a free side at the same scale and stacks above both neighbors on a narrow display", () => {
    const here = { x: -752, y: 1512, width: 720, height: 520 };
    const area = { x: -3840, y: -40, width: 3840, height: 2104 };
    const feed = { x: -1896, y: 1312, width: 1120, height: 720 };
    expect(nativeResultBounds(here, feed, area)).toEqual({ ...feed, x: -3040 });
    const small = { x: 240, y: 408, width: 560, height: 360 };
    expect(
      nativeResultBounds({ x: 812, y: 508, ...panel }, small, {
        x: 0,
        y: 0,
        width: 1200,
        height: 768,
      }),
    ).toEqual({ ...small, y: 36 });
  });

  it("shrinks in whole grid units and only covers the feed as a last resort", () => {
    const here = { x: 1300, y: 190, ...panel };
    const feed = { x: 588, y: 0, width: 700, height: 450 };
    const area = { x: 0, y: 0, width: 1660, height: 450 };
    expect(nativeResultBounds(here, feed, area)).toEqual({ x: 0, y: 0, width: 588, height: 378 });
    const snug = { x: 559, y: 0, width: 700, height: 450 };
    expect(nativeResultBounds(here, snug, area)).toEqual(snug);
    expect(nativeResultBounds(here, snug, { ...area, height: 449 })).toBeUndefined();
  });
});

describe("placing the native feed in physical pixels", () => {
  it("uses the work area's physical origin and aligns to the panel on a left-hand display", () => {
    const area = { x: -2400, y: -120, width: 2400, height: 1300 };
    const here = { x: -528, y: 250, width: 450, height: 325 };
    expect(nativeFeedBounds(here, area, 1.25)).toEqual({
      x: -1243,
      y: 250,
      width: 700,
      height: 450,
    });
  });

  it("fits a fractional scale, caps larger displays at 2× and keeps the 14:9 drawing grid", () => {
    expect(
      nativeFeedBounds(
        { x: 12, y: 480, width: 440, height: 338 },
        { x: 0, y: 0, width: 1290, height: 860 },
        1.375,
      ),
    ).toEqual({ x: 469, y: 323, width: 770, height: 495 });
    expect(
      nativeFeedBounds(
        { x: 0, y: 10, width: 1080, height: 640 },
        { x: 0, y: 0, width: 2560, height: 1440 },
        3,
      ),
    ).toEqual({ x: 1104, y: 10, width: 1120, height: 720 });
  });

  it("uses the space above a narrow screen's panel and shrinks to a whole step when necessary", () => {
    const here = { x: 412, y: 688, ...panel };
    const area = { x: 0, y: 0, width: 800, height: 1024 };
    expect(nativeFeedBounds(here, area, 1.25)).toEqual({
      x: 72,
      y: 223,
      width: 700,
      height: 450,
    });
    expect(nativeFeedBounds(here, area, 2)).toEqual({
      x: 0,
      y: 158,
      width: 798,
      height: 513,
    });
  });

  it("allows an exact fit but refuses overlap, off-screen placements and unreadable sizes", () => {
    const here = { x: 560, y: 220, ...panel };
    const area = { x: 0, y: 0, width: 920, height: 500 };
    expect(nativeFeedBounds(here, area, 1)).toEqual({ x: 0, y: 120, width: 560, height: 360 });
    expect(nativeFeedBounds({ ...here, x: 559 }, area, 1)).toBeUndefined();
    expect(nativeFeedBounds({ ...here, x: -999 }, area, 1)).toBeUndefined();
    expect(
      nativeFeedBounds({ x: 220, y: 170, ...panel }, { ...area, width: 800, height: 600 }, 2),
    ).toBeUndefined();
    expect(nativeFeedBounds(here, area, Number.NaN)).toBeUndefined();
  });

  it("stops sharing a display when the panel crosses onto another monitor", () => {
    const left = { x: 10, y: 50, ...panel };
    const right = { x: 2050, y: 50, ...panel };
    expect(roomForBoth(left, right, [wide, beside])).toBe(false);
  });
});
