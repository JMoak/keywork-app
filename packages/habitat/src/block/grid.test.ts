import { expect, it } from "vitest";
import { creatureRounding, figurePixel } from "./figure-art.ts";
import { townFit } from "./grid.ts";
import { pixelGrid } from "./pixel-grid.ts";

const street = { width: 104, height: 80, depth: 20, slab: 12, tall: 78 };

it("changes the creature pixel and the allowed town steps together", () => {
  // A creature is never drawn below its ruled half unit, so it rounds up between even scales.
  expect(creatureRounding).toBe("up");
  expect(figurePixel(1)).toBe(1);
  expect(figurePixel(2)).toBe(1);
  expect(figurePixel(3)).toBe(2);
  expect(figurePixel(4)).toBe(2);
  expect(figurePixel(5)).toBe(3);
  expect(pixelGrid("down").figurePixel(3)).toBe(1);
  expect(townFit(street, 349, 400).scale).toBe(3);
  expect(townFit(street, 350, 400)).toEqual({ scale: 3, pan: undefined });
  expect(pixelGrid("down").townFit(street, 350, 400)).toEqual({ scale: 4, pan: { x: 25, y: 0 } });
  for (const width of [50, 145, 249, 325, 550, 735]) {
    const { scale } = pixelGrid("even").townFit(street, width, 800);
    expect(pixelGrid("even").figurePixel(scale) * 2).toBe(scale);
  }
});

it("holds the occupied floor, the 85% and 70% fits and one-eighth crop boundaries", () => {
  const extent = { ...street, width: 106, sideMargin: 8, hasFigures: true };
  for (const [width, height, dpr, down, up, even] of [
    [90, 80, 1, [2, 1, 53, 38], [2, 1, 53, 38], [2, 1, 53, 38]],
    [100, 100, 2, [2, 1, 0, 0], [2, 1, 0, 0], [2, 1, 0, 0]],
    [224, 300, 1.25, [3, 1, 7, 0], [3, 2, 7, 0], [4, 2, 56, 0]],
    [230, 400, 1, [2, 1, 0, 0], [2, 1, 0, 0], [2, 1, 0, 0]],
    [231, 400, 1, [3, 1, 31.5, 0], [3, 2, 31.5, 0], [4, 2, 80.5, 0]],
    [1000, 200, 1, [2, 1, 0, 0], [2, 1, 0, 0], [2, 1, 0, 0]],
    [1000, 232, 1, [3, 1, 0, 1], [3, 2, 0, 1], [4, 2, 0, 40]],
    [281, 400, 1, [3, 1, 6.5, 0], [3, 2, 6.5, 0], [4, 2, 55.5, 0]],
    [228, 300, 1.5, [3, 1, 0, 0], [3, 2, 0, 0], [4, 2, 25, 0]],
    [343, 400, 1, [4, 2, 24.5, 0], [3, 2, 0, 0], [4, 2, 24.5, 0]],
    [500, 140, 2, [4, 2, 0, 16], [3, 2, 0, 0], [4, 2, 0, 16]],
    [294, 300, 2, [6, 3, 0, 0], [6, 3, 0, 0], [6, 3, 0, 0]],
  ] as const) {
    for (const [rule, [scale, pixel, x, y]] of [
      ["down", down],
      ["up", up],
      ["even", even],
    ] as const) {
      const grid = pixelGrid(rule);
      expect(grid.townFit(extent, width * dpr, height * dpr)).toEqual({
        scale,
        pan: x || y ? { x, y } : undefined,
      });
      expect(grid.figurePixel(scale)).toBe(pixel);
      const step = grid.rasterStep(scale, 3840, 2160);
      expect(grid.figurePixel(scale / step) * step).toBe(pixel);
    }
  }
  expect(townFit({ ...extent, hasFigures: false }, 100, 100).scale).toBe(1);
});
