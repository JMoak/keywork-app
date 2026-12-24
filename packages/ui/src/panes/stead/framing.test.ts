import {
  blockScene,
  creatureRounding,
  decoSilverKit,
  deviceMatrix,
  drawList,
  figurePixel,
  placeRectsOf,
  raisedEye,
  restCamera,
  townExtent,
  viewOf,
} from "@keywork-app/habitat/block";
import { noon, sketchTown } from "@keywork-app/habitat/block/testing";
import { expect, it } from "vitest";
import { frontLook, groundSeats, townRoom } from "../../shell/front.ts";
import { framedIn, frontFraming, handHeight, pictureRoom, stripDepth } from "./framing.ts";

it("uses the front seat up to the single row, with the whole island above the narrow feed when it fits", () => {
  const world = blockScene(sketchTown(4), {
    kit: decoSilverKit,
    now: noon,
    appearance: "night",
  }).world;
  for (const screen of [
    { width: 1920, height: 1032, dpr: 1.25 },
    { width: 900, height: 720, dpr: 1 },
  ]) {
    const seats = groundSeats(screen);
    const room = pictureRoom(townRoom(seats, false), frontLook.handBandPx);
    expect(room.height + handHeight).toBe(seats.town.height);
    let foot = 0;
    const frame = frontFraming(room, frontLook.holdsFromPx, (y) => {
      foot = y;
    });
    let scale: number | undefined;
    for (const quarter of [0, 1, 2, 3]) {
      const extent = townExtent(world, 0, { orbit: true, tight: quarter });
      const fit = frame({ ...screen, extent });
      scale ??= fit.scale;
      expect(fit.scale).toBe(scale);
      expect(Number.isInteger(fit.scale)).toBe(true);
      const across = (room.width * screen.dpr) / (extent.width - 4);
      expect(fit.scale).toBeGreaterThanOrEqual(0.85 * across);
      expect(fit.scale).toBeLessThanOrEqual(Math.max(2, Math.ceil(across)));
      expect(fit.slab).toBe(extent.slab);
      expect(extent.height * fit.scale).toBeLessThanOrEqual(room.height * screen.dpr);
      const islandHeight = ((extent.tall - extent.slab + (fit.slab ?? 0)) * scale) / screen.dpr;
      const base = screen.height / 2 + (fit.offset.y * scale) / screen.dpr + islandHeight / 2;
      const margin = ((extent.height - extent.tall) * scale) / (2 * screen.dpr);
      const target = seats.rows ? room.height - margin : room.height * 0.8;
      expect(Math.abs(base - target) * screen.dpr).toBeLessThanOrEqual(0.5 + 1e-6);
      expect(foot).toBe(Math.min(room.height, Math.ceil(base) + 4));
      expect(foot + handHeight).toBeLessThanOrEqual(seats.town.height);
    }
  }
});

it("keeps the rock at the same height as the population and street width change", () => {
  const room = { x: 14, y: 27, width: 690, height: 740 };
  const screen = { width: 1600, height: 1000, dpr: 1.25 };
  const frame = framedIn(room);
  for (const count of [1, 2, 3, 4, 5, 6, 9]) {
    const { world } = blockScene(sketchTown(count), {
      kit: decoSilverKit,
      appearance: "day",
      now: noon,
    });
    const extent = townExtent(world, 0, { orbit: true });
    const fit = frame({ ...screen, extent });
    const view = viewOf(world, screen.width * screen.dpr, screen.height * screen.dpr, 0, {
      orbit: true,
      ...fit,
    });
    let anchor: number | undefined;
    for (const turn of [0, 0.25, 0.5, 0.75, 1]) {
      const list = drawList(world, restCamera(turn, 0), view);
      const foot = ((list.pivot.y + view.slab) * view.scale) / screen.dpr;
      anchor ??= foot;
      expect(foot).toBe(anchor);
      expect(Math.abs(foot - room.y - room.height * 0.8)).toBeLessThanOrEqual(
        view.scale / screen.dpr / 2 + 1e-6,
      );
    }
  }
});

it("keeps as much of the island under a narrow street as the strip holds, down to a cropped strip", () => {
  const world = blockScene(sketchTown(3), {
    kit: decoSilverKit,
    now: noon,
    appearance: "day",
  }).world;
  const extent = townExtent(world, 0, { orbit: true });
  const above = extent.height - extent.slab;
  for (const [height, slab] of [
    [540, extent.slab],
    [400, 26],
    [380, 19],
    [360, stripDepth],
  ] as const) {
    const room = { x: 0, y: 0, width: 1188, height };
    const fit = framedIn(room)({ ...room, extent, dpr: 1 });
    expect(fit.scale).toBe(3);
    expect(fit.pan).toBeUndefined();
    expect(fit.slab).toBe(slab);
    if (slab === stripDepth) continue;
    expect((above + slab) * 3).toBeLessThanOrEqual(height);
    if (slab < extent.slab) expect((above + slab + 1) * 3).toBeGreaterThan(height);
  }
  const room = { x: 0, y: 0, width: 1188, height: 360 };
  const fit = framedIn(room)({ ...room, extent, dpr: 1 });
  expect(extent.slab).toBeGreaterThan(fit.slab ?? 0);
  const view = viewOf(world, room.width, room.height, 0, { orbit: true, ...fit });
  const street = drawList(world, restCamera(0, 0), view).quads.find(
    (q) => "texture" in q.paint && q.paint.texture.marks?.some((m) => m.detail === "road"),
  );
  if (!street || !("texture" in street.paint)) throw new Error("missing street");
  const { width, height, indices } = street.paint.texture;
  const stone = (row: number) =>
    indices.slice(row * width, (row + 1) * width).filter(Boolean).length;
  expect(stone(height - 10)).toBe(width);
  expect(stone(height - 5)).toBeLessThan(width);
  expect(stone(height - 2)).toBeLessThan(stone(height - 5));
  expect(stone(height - 2)).toBeGreaterThan(0);
  const full = framedIn({ ...room, height: 900 })({ ...room, height: 900, extent, dpr: 1 });
  expect(full.slab).toBe(extent.slab);
});

it("pans only at the minimum step, below 85% fill when only the street ends crop or below 70% whatever crops, and within an eighth of an even step when creatures round down", () => {
  for (const count of [1, 3, 5, 9, 16]) {
    const { world } = blockScene(sketchTown(count), {
      kit: decoSilverKit,
      now: noon,
      appearance: "night",
    });
    const extent = townExtent(world, 0, { orbit: true });
    for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5]) {
      for (const width of [179, 361, 514, 645, 789, 907, 1152, 1420, 1920]) {
        for (const height of [271, 593, 1003]) {
          const room = { x: 17, y: 23, width, height };
          const fit = framedIn(room)({ width: 2011, height: 1127, extent, dpr });
          const { scale, offset, pan, step = 1 } = fit;
          const pixel = figurePixel(scale);
          for (const n of [scale, pixel, step]) {
            expect(n).toBeGreaterThanOrEqual(1);
            expect(Number.isInteger(n)).toBe(true);
          }
          expect(scale % step).toBe(0);
          expect(pixel % step).toBe(0);
          for (const n of [offset.x, offset.y]) {
            expect(n * scale).toBeCloseTo(Math.round(n * scale));
          }
          const strip = extent.street && width / height >= 1.95;
          const trim = strip ? Math.max(0, extent.slab - stripDepth) : 0;
          const w = Math.round(width * dpr);
          const h = Math.round(height * dpr);
          const ideal = Math.min(w / (extent.width - 4), h / (extent.height - trim));
          const floor = Math.floor(ideal);
          const evenStep = creatureRounding === "down" && floor % 2 === 1;
          const standsWhole = (extent.tall - trim) * (floor + 1) <= h;
          const stepUp =
            floor < ideal * 0.7 ||
            (floor < ideal * 0.85 && standsWhole) ||
            (evenStep && ideal >= (floor + 1) * 0.875);
          expect(scale).toBe(Math.max(2, stepUp ? floor + 1 : floor));
          const deepest = Math.floor((height * dpr) / scale - (extent.height - extent.slab));
          expect(fit.slab).toBe(
            strip ? Math.max(extent.slab - trim, Math.min(extent.slab, deepest)) : extent.slab,
          );
          expect(!!pan).toBe((extent.width - 4) * scale > w || (extent.tall - trim) * scale > h);
          if (pan) expect(floor < 2 || stepUp).toBe(true);
        }
      }
    }
  }
});

it("holds a whole scale through a turn and crops only by the pan allowance", () => {
  for (const count of [1, 3, 6]) {
    const world = blockScene(sketchTown(count), {
      kit: decoSilverKit,
      now: noon,
      appearance: "night",
    }).world;
    for (const [width, height, dpr] of [
      [625, 570, 1],
      [810, 270, 2],
      [240, 180, 1],
    ] as const) {
      const room = { x: 12, y: 8, width, height };
      const screen = { width: 1100, height: 700, dpr };
      let scale: number | undefined;
      for (const step of [0, 0.25, 0.5, 0.75, 1]) {
        const lens = { orbit: true, tight: Math.floor(step), corners: step === 0.5 };
        const fit = framedIn(room)({ ...screen, extent: townExtent(world, 0, lens) });
        scale ??= fit.scale;
        expect(fit.scale).toBe(scale);
        const view = viewOf(world, screen.width * dpr, screen.height * dpr, 0, { ...lens, ...fit });
        const list = drawList(world, restCamera(step, 0), view);
        let x0 = Infinity,
          y0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity;
        for (const quad of list.quads) {
          const [a, b, c, d, x, y] = deviceMatrix(quad, view.scale, list.atRest);
          const w = quad.width,
            h = quad.height;
          x0 = Math.min(x0, x + Math.min(a * w, 0) + Math.min(c * h, 0));
          x1 = Math.max(x1, x + Math.max(a * w, 0) + Math.max(c * h, 0));
          y0 = Math.min(y0, y + Math.min(b * w, 0) + Math.min(d * h, 0));
          y1 = Math.max(y1, y + Math.max(b * w, 0) + Math.max(d * h, 0));
        }
        const dx = Math.ceil(fit.pan?.x ?? 0);
        const dy = Math.ceil(fit.pan?.y ?? 0);
        expect(x0).toBeGreaterThanOrEqual(room.x * dpr - dx);
        expect(y0).toBeGreaterThanOrEqual(room.y * dpr - dy);
        expect(x1).toBeLessThanOrEqual((room.x + width) * dpr + dx);
        expect(y1).toBeLessThanOrEqual((room.y + height) * dpr + dy);
        expect(Math.max((x1 - x0) / width, (y1 - y0) / height) / dpr).toBeGreaterThanOrEqual(0.7);
      }
    }
  }
});

it("ends a panned street between buildings on both tiers", () => {
  for (const count of [9, 16]) {
    const { world } = blockScene(sketchTown(count), {
      kit: decoSilverKit,
      now: noon,
      appearance: "night",
    });
    for (const width of [445, 918, 1108]) {
      for (const camera of [
        restCamera(0, 0),
        restCamera(0, 0, true),
        restCamera(0, raisedEye),
        restCamera(0, raisedEye, true),
      ]) {
        const view = viewOf(world, width, 900, camera.eye, { orbit: true, offset: { x: 0, y: 0 } });
        for (const focus of [undefined, world.cast[0]?.slug, world.cast.at(-1)?.slug]) {
          const list = drawList(world, camera, view, 0, 0, { focus });
          const plots = placeRectsOf(list);
          expect(plots.size).toBeGreaterThanOrEqual(count);
          for (const rect of plots.values()) {
            const x = Math.round(rect.x * view.scale);
            const end = Math.round((rect.x + rect.width) * view.scale);
            expect(end <= 0 || x >= width || (x >= 0 && end <= width)).toBe(true);
          }
        }
      }
    }
  }
});
