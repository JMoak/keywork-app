import { describe, expect, it } from "vitest";
import { raisedEye, restCamera } from "./camera.ts";
import { drawList, viewOf } from "./draw-list.ts";
import { decoSilverKit } from "./kits/index.ts";
import { resolveBlockPalette } from "./palette.ts";
import { rasterizePicture } from "./raster.ts";
import { blockScene } from "./scene.ts";
import { type Backdrop, backdropOf, checkerPaints, moonSize, skyPixel } from "./sky.ts";
import { night as dark, sketchPartnerships, sketchTown } from "./testing.ts";

const view = { scale: 2, width: 1008, height: 580, depth: 112, slab: 24 };

function disc(rects: readonly Backdrop[]) {
  const rows = rects.filter((rect) => rect.role === "orb" && rect.alpha === undefined);
  const top = Math.min(...rows.map((rect) => rect.y));
  const bottom = Math.max(...rows.map((rect) => rect.y + rect.height));
  const left = Math.min(...rows.map((rect) => rect.x));
  const right = Math.max(...rows.map((rect) => rect.x + rect.width));
  return { rows, top, bottom, left, right };
}

describe("the sky", () => {
  it("keeps the moon's face inside the disc and out of the daylight sky", () => {
    const night = backdropOf(decoSilverKit.colours.night, view);
    const day = backdropOf(decoSilverKit.colours.day, view);
    for (const role of ["moonDust", "moonStone", "moonLimb"]) {
      const patches = night.filter((rect) => rect.role === role);
      expect(patches.length).toBeGreaterThan(0);
      expect(day.some((rect) => rect.role === role)).toBe(false);
      for (const patch of patches)
        expect(
          night.some(
            (rect) =>
              rect.role === "orb" &&
              rect.alpha === undefined &&
              rect.y === patch.y &&
              rect.x <= patch.x &&
              rect.x + rect.width >= patch.x + patch.width,
          ),
        ).toBe(true);
    }
    expect(night.some((rect) => rect.role === "orb" && rect.alpha !== undefined)).toBe(false);
  });

  it("draws the sheet's sun: one centred disc and halo, ringed by rays clear of the disc", () => {
    const day = backdropOf(decoSilverKit.colours.day, view);
    const sun = day.filter((rect) => rect.role === "orb");
    const rays = sun.filter((rect) => rect.alpha === 0.3);
    const centred = sun.filter((rect) => rect.alpha !== 0.3);
    expect(centred.some((rect) => rect.dither)).toBe(true);
    expect(new Set(centred.map((rect) => rect.x + rect.width / 2)).size).toBe(1);
    expect(rays.length).toBeGreaterThan(12);
    for (const ray of rays)
      expect(
        sun.some(
          (rect) =>
            rect.alpha === undefined &&
            rect.y === ray.y &&
            rect.x < ray.x + ray.width &&
            ray.x < rect.x + rect.width,
        ),
      ).toBe(false);
  });

  it("keeps the moon small however large the window", () => {
    const large = { ...view, width: 3840, height: 2160 };
    const { rows, left, right } = disc(backdropOf(decoSilverKit.colours.night, large));
    expect(rows).toHaveLength(2 * moonSize.cap);
    expect(right - left).toBe(2 * moonSize.cap * large.scale);
  });

  it("seats the moon behind the tallest roofline, rising clear of it", () => {
    const world = blockScene(sketchTown(9, dark), {
      kit: decoSilverKit,
      appearance: "night",
      now: dark,
      partnerships: sketchPartnerships(9),
    }).world;
    const town = viewOf(world, 1008, 580, raisedEye);
    const list = drawList(world, restCamera(0, raisedEye), town, 0, 0);
    const moon = disc(backdropOf(decoSilverKit.colours.night, town, list));
    const roofs = list.quads
      .filter((quad) => quad.light !== undefined && !quad.figure)
      .map(({ matrix: [a, , , d, x, y], width, height }) => ({
        left: x * town.scale,
        right: (x + a * width) * town.scale,
        top: y * town.scale,
        bottom: (y + d * height) * town.scale,
      }))
      .filter(
        (face) =>
          face.left < moon.right &&
          moon.left < face.right &&
          face.top < moon.bottom &&
          moon.top < face.bottom,
      );
    expect(roofs.length).toBeGreaterThan(0);
    expect(Math.min(...roofs.map((face) => face.top))).toBeGreaterThan(moon.top);
  });

  it("lays every checker on the sky's lattice: whole cells, the even ones, at a scale whose lattice is shifted", () => {
    const world = blockScene(sketchTown(9, dark), {
      kit: decoSilverKit,
      appearance: "night",
      now: dark,
      partnerships: sketchPartnerships(9),
    }).world;
    // 175%: two device pixels a sky pixel, and the lattice shifted one pixel each way.
    const odd = { ...viewOf(world, 1008, 580, raisedEye), scale: 1.75 };
    const s = skyPixel(odd);
    const drawn = drawList(world, restCamera(1, raisedEye), odd, 0, 0);
    const phase = (n: number) => ((Math.round(n * odd.scale) % s) + s) % s;
    const shift = (n: number) => (phase(n) ? n : n + 1 / odd.scale);
    const list = {
      ...drawn,
      pivot: { ...drawn.pivot, x: shift(drawn.pivot.x), y: shift(drawn.pivot.y) },
    };
    const grid = { x: phase(list.pivot.x), y: phase(list.pivot.y) };
    expect(s).toBe(2);
    expect(grid).toEqual({ x: 1, y: 1 });
    for (const colours of [decoSilverKit.colours.night, decoSilverKit.colours.day]) {
      const checkered = backdropOf(colours, odd, list).filter((rect) => rect.dither);
      // Lamp glows and the moon's halo by night, the bands and the sun's halo by day.
      expect(checkered.length).toBeGreaterThan(colours.night ? 100 : 50);
      for (const rect of checkered) {
        expect((rect.x - grid.x) % s === 0 && (rect.y - grid.y) % s === 0).toBe(true);
        expect(rect.width % s).toBe(0);
        for (let y = rect.y; y < rect.y + rect.height; y++)
          for (let x = rect.x; x < rect.x + rect.width; x++) {
            const cell = Math.floor((x - grid.x) / s) + Math.floor((y - grid.y) / s);
            const even = (cell & 1) === 0;
            if (checkerPaints(rect, s, x, y) !== even)
              expect.fail(`${rect.role} at (${x}, ${y}) should be ${even ? "painted" : "clear"}`);
          }
      }
    }
    // The raster painter paints those cells and no others.
    const rect: Backdrop = {
      x: 1,
      y: 3,
      width: 8,
      height: 4,
      role: "lamp",
      dither: true,
      odd: true,
    };
    const tiny = { ...odd, width: 12, height: 9 };
    const palette = resolveBlockPalette(decoSilverKit, "night");
    const ground = rasterizePicture(
      { list: { ...list, view: tiny, quads: [] }, backdrop: [], lights: [] },
      palette,
    );
    const painted = rasterizePicture(
      { list: { ...list, view: tiny, quads: [] }, backdrop: [rect], lights: [] },
      palette,
    );
    for (let y = 0; y < tiny.height; y++)
      for (let x = 0; x < tiny.width; x++) {
        const at = (y * tiny.width + x) * 4;
        const changed = [0, 1, 2].some((c) => painted.rgba[at + c] !== ground.rgba[at + c]);
        const inside = x >= 1 && x < 9 && y >= 3 && y < 7;
        const cell = Math.floor((x - 1) / 2) + Math.floor((y - 1) / 2);
        expect(changed).toBe(inside && (cell & 1) === 0);
      }
  });
});
