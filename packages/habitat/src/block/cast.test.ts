import { describe, expect, it } from "vitest";
import { creatureReading } from "../creature/semantic.ts";
import { levelEye, raisedEye, restCamera } from "./camera.ts";
import { standingFor } from "./cast.ts";
import { type DrawList, drawList, type Quad, viewOf } from "./draw-list.ts";
import { covers } from "./hit.ts";
import { firstKit, kits } from "./kits/index.ts";
import type { BlockWorld } from "./model.ts";
import { figureRectsOf } from "./places.ts";
import { blockScene } from "./scene.ts";
import { noon, sketchPartnerships, sketchTown } from "./testing.ts";
import { opaqueAt } from "./texture.ts";

const views = [0, 1, 2, 3].flatMap((quarter) => [
  { quarter, corner: false },
  { quarter, corner: true },
]);

describe("the creatures of the town, from every side and every corner", () => {
  it("counts all opaque texels when several land on the same cell at a corner", () => {
    const { world } = blockScene(sketchTown(1, noon), {
      kit: firstKit,
      appearance: "day",
      now: noon,
      partnerships: sketchPartnerships(1),
    });
    const positions = standingFor(world, restCamera(0, levelEye, true), 1.75);
    expect(positions.get("c00")).toEqual({ x: -30, z: 10 });
  });

  it("makes room at the porch in residence order without taking a resident away from its door", () => {
    const state = sketchTown(5);
    const order = ["c03", "c02", "c00", "c01", "c04"];
    const readings = Object.fromEntries(
      order.map((slug) => [
        slug,
        {
          ...creatureReading(state, slug, noon),
          state: slug === "c04" ? ("working" as const) : ("porch" as const),
        },
      ]),
    );
    const { world } = blockScene(state, {
      kit: firstKit,
      appearance: "day",
      now: noon,
      order,
      readings,
    });
    for (const scale of [1, 1.5, 2.99, 3, 3.776])
      for (const quarter of [0, 0.25, 0.5, 0.75, 1]) {
        const camera = restCamera(quarter, levelEye);
        const standing = standingFor(world, camera, scale);
        const view = viewOf(world, 900, 720, levelEye, { orbit: true, scale });
        const street = (town: BlockWorld, tick: number) =>
          figureRectsOf(drawList(town, camera, view, tick, 0, { standing }));
        const first = street(world, 0);
        expect(first.size).toBe(order.length);
        const alone = street(
          { ...world, cast: world.cast.filter((member) => member.slug === "c04") },
          0,
        );
        expect(first.get("c04")).toEqual(alone.get("c04"));
        expect(street({ ...world, cast: [...world.cast].reverse() }, 7)).toEqual(first);
        const people = [...first].sort((a, b) => a[1].x - b[1].x);
        expect(people.map(([slug]) => slug).filter((slug) => slug !== "c04")).toEqual(
          order.slice(0, 4),
        );
        let right = -Infinity;
        for (const [, rect] of people) {
          expect(rect.x - right).toBeGreaterThanOrEqual(2);
          right = rect.x + rect.width;
        }
      }
  });

  it("shows every creature in the frame of a town of 1, 5 and 9, and stands each one at home in the open", () => {
    for (const kit of kits) {
      for (const count of [1, 5, 9]) {
        const eye = count >= 3 ? raisedEye : levelEye;
        const world = blockScene(sketchTown(count), {
          kit,
          appearance: "night",
          now: noon,
          partnerships: sketchPartnerships(count),
        }).world;
        for (const { quarter, corner } of views) {
          const view = `${kit.id}, ${count} creatures, quarter ${quarter}${corner ? " corner" : ""}`;
          const list = drawList(
            world,
            restCamera(quarter, eye, corner),
            viewOf(world, 1008, 580, eye),
          );
          const seen = seenIn(list);
          for (const slug of everyone(world)) {
            const shown = seen.get(slug) ?? { body: 0, open: 0, through: 0 };
            expect(shown.open + shown.through, `${slug} in ${view}`).toBeGreaterThan(0);
          }
          for (const member of world.cast) {
            const shown = seen.get(member.slug) ?? { body: 1, open: 0, through: 0 };
            expect(shown.open / shown.body, `${member.slug} in ${view}`).toBeGreaterThanOrEqual(
              corner ? 0.1 : 0.5,
            );
          }
        }
      }
    }
    // About 120 frames, each with every creature pixel counted: as long as the repository's other
    // whole-town render tests, and given the same allowance.
  }, 60_000);
});

interface Seen {
  body: number;
  open: number;
  through: number;
}

function everyone(world: BlockWorld): string[] {
  return [
    ...world.cast.map((member) => member.slug),
    ...world.walkers.flatMap((walker) =>
      walker.target?.kind === "creature" ? [walker.target.creature] : [],
    ),
  ];
}

function seenIn(list: DrawList): Map<string, Seen> {
  const bounds = list.quads.map(boundsOf);
  const seen = new Map<string, Seen>();
  list.quads.forEach((quad, drawn) => {
    const target = quad.hit?.target;
    if (target?.kind !== "creature") return;
    const held = seen.get(target.creature) ?? { body: 0, open: 0, through: 0 };
    seen.set(target.creature, held);
    if (!("texture" in quad.paint)) {
      held.through += 1;
      return;
    }
    const texture = quad.paint.texture;
    const [sx, , , sy, left, top] = quad.matrix;
    const over = list.quads.filter((_, later) => {
      const box = bounds[later];
      return (
        later > drawn &&
        box !== undefined &&
        box.right > left &&
        box.left < left + sx * texture.width &&
        box.bottom > top &&
        box.top < top + sy * texture.height
      );
    });
    for (let v = 0; v < texture.height; v += 1) {
      for (let u = 0; u < texture.width; u += 1) {
        if (!opaqueAt(texture, u, v)) continue;
        held.body += 1;
        if (!over.some((nearer) => covers(nearer, left + (u + 0.5) * sx, top + (v + 0.5) * sy)))
          held.open += 1;
      }
    }
  });
  return seen;
}

function boundsOf(quad: Quad): { left: number; top: number; right: number; bottom: number } {
  const [a, b, c, d, e, f] = quad.matrix;
  const xs = [0, a * quad.width, c * quad.height, a * quad.width + c * quad.height];
  const ys = [0, b * quad.width, d * quad.height, b * quad.width + d * quad.height];
  return {
    left: e + Math.min(...xs),
    top: f + Math.min(...ys),
    right: e + Math.max(...xs),
    bottom: f + Math.max(...ys),
  };
}
