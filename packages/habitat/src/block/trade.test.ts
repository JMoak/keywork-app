import { describe, expect, it } from "vitest";
import { raisedEye, restCamera } from "./camera.ts";
import { type DrawList, drawList, moves, viewOf } from "./draw-list.ts";
import { hitAt, lineAt } from "./hit.ts";
import { jarsPerStall, type StallSpec, stallNames } from "./kit.ts";
import { decoSilverKit, kits } from "./kits/index.ts";
import { marketCell, workshopCell } from "./layout.ts";
import type { BlockWorld } from "./model.ts";
import { blockScene } from "./scene.ts";
import { backdropKey } from "./sky.ts";
import { noon, sketchTown, slugOf } from "./testing.ts";
import { type MarketNow, nextShelfChange, saleMs, shelvesAt, supplyMs } from "./trade.ts";

const stall = (name: string, jars: number, more: Partial<StallSpec> = {}): StallSpec => ({
  name,
  jars,
  standing: "open",
  ...more,
});

const plans = [stall("Claude", 4), stall("ChatGPT", 9)];

function townWith(market: MarketNow | undefined, now = noon, kit = decoSilverKit): BlockWorld {
  return blockScene(sketchTown(3), { kit, appearance: "night", now, market }).world;
}

function seenAt(world: BlockWorld, now: number, eye = 0): DrawList {
  return drawList(world, restCamera(0, eye), viewOf(world, 1600, 420, eye), 0, 0, { now });
}

function marketOf(world: BlockWorld) {
  return world.cells.flatMap((cell) => cell.items).find((item) => item.what === "market");
}

function litPixels(world: BlockWorld): number {
  let lit = 0;
  for (const part of marketOf(world)?.parts ?? []) {
    const face = "box" in part ? part.box.faces.pz : undefined;
    if (!face || !("texture" in face)) continue;
    const { indices, roles } = face.texture;
    for (const index of indices) if (roles[index - 1] === "lamp") lit += 1;
  }
  return lit;
}

describe("the market", () => {
  it("is built once a plan is connected, and not before", () => {
    expect(marketOf(townWith(undefined))).toBeUndefined();
    expect(marketOf(townWith({ stalls: [] }))).toBeUndefined();
    expect(marketOf(townWith({ stalls: plans }))).toBeDefined();
  });

  it("stands past the last workshop on the front of the street, however many there are", () => {
    for (let count = 0; count <= 24; count += 1) {
      const homes = Array.from({ length: count }, (_, rank) => workshopCell(rank));
      const cell = marketCell(homes);
      expect(cell.cz).toBe(0);
      for (const home of homes) if (home.cz === 0) expect(home.cx).toBeLessThan(cell.cx);
    }
  });

  it.each(kits.map((kit) => [kit.id, kit] as const))(
    "shows more light the more of a plan is left, in %s",
    (_id, kit) => {
      const lit = Array.from({ length: jarsPerStall + 1 }, (_, jars) =>
        litPixels(townWith({ stalls: [stall("Claude", jars)] }, noon, kit)),
      );
      for (let jars = 1; jars <= jarsPerStall; jars += 1)
        expect(lit[jars]).toBeGreaterThan(lit[jars - 1] ?? Number.POSITIVE_INFINITY);
    },
  );

  it("lights the road only from an open stall with something on its shelves", () => {
    const strength = (spec: StallSpec) =>
      marketOf(townWith({ stalls: [spec] }))?.lights?.[0]?.strength ?? 0;
    expect(strength(stall("Claude", 10))).toBeGreaterThan(strength(stall("Claude", 2)));
    expect(strength(stall("Claude", 0, { standing: "out" }))).toBe(0);
    expect(strength(stall("Claude", 7, { standing: "closed" }))).toBe(0);
  });

  it("names the plan of the stall under the pointer", () => {
    const usedUp = "ChatGPT · used up for this week · starts again Saturday 16:58";
    const stalls = [
      stall("Claude", 4),
      stall("ChatGPT", 0, { standing: "out", line: usedUp }),
      stall("Other", 7, { standing: "closed" }),
    ];
    for (const eye of [0, raisedEye]) {
      const list = seenAt(townWith({ stalls }), noon, eye);
      const lines = new Set<string>();
      const own = list.quads.filter((quad) => quad.hit?.target.kind === "market");
      for (const { matrix, width, height } of own) {
        const [a, b, c, d, e, f] = matrix;
        for (const u of [0.2, 0.5, 0.8])
          for (const v of [0.1, 0.5, 0.9]) {
            const x = e + a * u * width + c * v * height;
            const y = f + b * u * width + d * v * height;
            if (hitAt(list, x, y)?.target.kind === "market") lines.add(lineAt(list, x, y) ?? "");
          }
      }
      expect([...lines].sort()).toEqual([
        usedUp,
        "Claude · about 40% left",
        "Other · no reading",
        "the market · the plans your creatures work on",
      ]);
    }
  });

  it("has room for as many stalls as it can name, and draws no more", () => {
    const many = Array.from({ length: stallNames.length + 2 }, (_, i) => stall(`plan ${i}`, 5));
    expect(marketOf(townWith({ stalls: many }))?.lights).toHaveLength(stallNames.length);
  });
});

describe("a light leaving the market", () => {
  const sold = (to: string, at = 1): MarketNow => ({
    stalls: plans,
    sales: [{ stall: at, to, sent: noon }],
  });

  it("is drawn only while it flies", () => {
    const world = townWith(sold(slugOf(0)));
    const still = seenAt(world, noon - 1).quads.length;
    expect(seenAt(world, noon + saleMs / 2).quads.length).toBeGreaterThan(still);
    expect(seenAt(world, noon + saleMs).quads).toHaveLength(still);
    const quiet = { ...world, cast: [], walkers: [], cells: [] };
    expect(moves(quiet, noon + saleMs / 2)).toBe(true);
    expect(moves(quiet, noon + saleMs)).toBe(false);
  });

  it("goes from the stall to the workshop it was sold to, on the town's own pixels", () => {
    const world = townWith(sold(slugOf(0)));
    const along = [0, 0.25, 0.5, 0.75, 0.999].map((share) => {
      const flying = seenAt(world, noon + saleMs * share).quads.find((quad) =>
        quad.caption?.line.startsWith("the market · light from ChatGPT"),
      );
      if (!flying) throw new Error("the light is not drawn");
      return flying;
    });
    for (const { matrix } of along) {
      expect(Number.isInteger(matrix[4])).toBe(true);
      expect(Number.isInteger(matrix[5])).toBe(true);
    }
    const xs = along.map(({ matrix }) => matrix[4]);
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
    expect(along[2]?.matrix[5]).toBeLessThan(along[0]?.matrix[5] ?? 0);
  });

  it("is left out for a creature that is gone or a stall that is not there", () => {
    expect(townWith(sold("nobody")).trade?.sales).toHaveLength(0);
    expect(townWith(sold(slugOf(0), 5)).trade?.sales).toHaveLength(0);
  });
});

describe("a plan starting again", () => {
  const supplied: MarketNow = {
    stalls: [stall("Claude", 10), stall("ChatGPT", 6)],
    supply: { stall: 0, from: 2, sent: noon },
  };

  it("fills the shelves one light at a time, up to the reading and no further", () => {
    const jars = [shelvesAt(supplied, noon)[0]?.jars];
    const times: number[] = [];
    for (
      let at = nextShelfChange(supplied, noon);
      at !== undefined;
      at = nextShelfChange(supplied, at)
    ) {
      expect(shelvesAt(supplied, at - 1)[0]?.jars).toBe(jars.at(-1));
      jars.push(shelvesAt(supplied, at)[0]?.jars);
      times.push(at);
    }
    expect(jars).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(times.at(-1)).toBeLessThan(noon + supplyMs(8));
    expect(shelvesAt(supplied, noon + supplyMs(8))[0]?.jars).toBe(10);
    expect(shelvesAt(supplied, noon + 1e9)[1]).toBe(supplied.stalls[1]);
  });

  it("opens a stall that was out with its first light", () => {
    const market = { ...supplied, supply: { stall: 0, from: 0, sent: noon } };
    expect(shelvesAt(market, noon)[0]).toMatchObject({ jars: 0, standing: "out" });
    const first = nextShelfChange(market, noon) ?? 0;
    expect(shelvesAt(market, first)[0]).toMatchObject({ jars: 1, standing: "open" });
  });

  it("brings nothing to a stall that is closed, already full or not there", () => {
    const closed = { ...supplied, stalls: [stall("Claude", 10, { standing: "closed" as const })] };
    const full = { ...supplied, supply: { stall: 0, from: 10, sent: noon } };
    const absent = { ...supplied, supply: { stall: 7, from: 0, sent: noon } };
    for (const market of [closed, full, absent]) {
      expect(nextShelfChange(market, noon)).toBeUndefined();
      expect(townWith(market).trade?.supply).toBeUndefined();
      expect(shelvesAt(market, noon + 6000)).toEqual(market.stalls);
    }
  });

  it("never has the sky painted again while the airship and its lights are out", () => {
    const world = townWith(supplied, noon + 1e9);
    const colours = decoSilverKit.colours.night;
    const key = (now: number): string => {
      const list = seenAt(world, now);
      return backdropKey(colours, list.view, list);
    };
    const before = key(noon - 1);
    for (let since = 0; since < supplyMs(8); since += 1500) expect(key(noon + since)).toBe(before);
  });
});

describe("waiting for a plan to start again", () => {
  it("is done at the market's counter, first come at its head, once there is a market", () => {
    const waiting = [2, 0].map((index, place) => ({
      creature: slugOf(index),
      cloud: true,
      reason: "limited" as const,
      since: noon + place,
    }));
    const stands = (market: MarketNow | undefined) => {
      const { world } = blockScene(sketchTown(3), {
        kit: decoSilverKit,
        appearance: "night",
        now: noon,
        market,
        waiting,
      });
      return waiting.map(
        ({ creature }) => world.cast.find(({ slug }) => slug === creature)?.stands.cell,
      );
    };
    const cell = marketCell([0, 1, 2].map(workshopCell));
    expect(stands({ stalls: [stall("Claude", 0, { standing: "out" })] })).toEqual([cell, cell]);
    expect(stands(undefined)).not.toContainEqual(cell);
  });
});

describe("the market from above", () => {
  it.each(kits.map((kit) => [kit.id, kit] as const))(
    "is made of whole texels from every side, in %s",
    (_id, kit) => {
      for (let count = 1; count <= stallNames.length; count += 1) {
        const world = townWith(
          { stalls: stallNames.slice(0, count).map((name) => stall(name, 6)) },
          noon,
          kit,
        );
        for (const quarter of [0, 1, 2, 3])
          for (const eye of [0, raisedEye]) {
            const { quads } = drawList(
              world,
              restCamera(quarter, eye),
              viewOf(world, 1600, 700, eye),
              0,
              0,
              { now: noon },
            );
            for (const { paint, width, height, matrix } of quads) {
              if (!("texture" in paint) || !matrix.every(Number.isFinite)) continue;
              const { texture } = paint;
              expect([texture.width, texture.height].every(Number.isInteger)).toBe(true);
              for (const mark of texture.marks ?? []) {
                expect(mark.x + mark.width).toBeLessThanOrEqual(width);
                expect(mark.y + mark.height).toBeLessThanOrEqual(height);
              }
            }
          }
      }
    },
  );

  it("stands on the street from the front and from behind, and leaves it even at the sides", () => {
    const world = townWith({ stalls: plans });
    for (const quarter of [0, 1, 2, 3]) {
      const view = viewOf(world, 1600, 420, 0);
      const { quads, pivot } = drawList(world, restCamera(quarter, 0), view, 0, 0, { now: noon });
      const [street] = quads.filter(({ hit, width }) => !hit && width > (world.street?.width ?? 0));
      const left = street?.matrix[4] ?? Number.NaN;
      const right = left + (street?.width ?? Number.NaN);
      if (quarter % 2) expect(Math.abs(pivot.x - left - (right - pivot.x))).toBeLessThanOrEqual(1);
      for (const { hit, matrix, width } of quads) {
        if (hit?.target.kind !== "market" || quarter % 2) continue;
        const ends = [matrix[4], matrix[4] + matrix[0] * width];
        expect(Math.min(...ends)).toBeGreaterThanOrEqual(left);
        expect(Math.max(...ends)).toBeLessThanOrEqual(right);
      }
    }
  });
});
