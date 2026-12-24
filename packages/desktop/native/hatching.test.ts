import { expect, test } from "bun:test";
import { drawList, figureRectsOf } from "../../habitat/src/block/index.ts";
import { creatureIds } from "../../habitat/src/skins/index.ts";
import { withFiguresMoved } from "../../ui/src/panes/stead/block/scene-motion.ts";
import { drawTown, type TownFrame, townFrames } from "./blocks.ts";
import { createDoings } from "./doings.ts";
import { hatchlings } from "./first.ts";
import { aloneMs, candidateLine, lightMs, nodMs } from "./hatching.ts";
import { townView } from "./picture.ts";

const figures = hatchlings.map(({ skin, hue }) => ({ figure: skin, hue }));
const nobody = { items: [] };

function street(motion = 1) {
  const doings = createDoings();
  const begun = Date.now();
  const draw = townFrames([], nobody, begun, new WeakMap(), doings);
  const card = { figures, since: begun };
  return {
    begun,
    doings,
    ask: () => {
      doings.hatching = card;
    },
    go: (place: number, after: number) => {
      doings.hatching = { ...card, went: { place, at: begun + after } };
    },
    // `at` counts from the first picture of the street.
    look: (at: number, chosen = 0) => draw(request(at, chosen, motion)),
  };
}

function request(at: number, chosen: number, motion = 1) {
  return [1280, 372, 0, 0, 0, 0, 0, 1000 + at, 372, 1280, 372, 0, 0, motion, 0, 0, chosen];
}

/** Where each creature's middle and foot are drawn, from the middle of the picture. */
function seen(frame: TownFrame) {
  const view = townView(frame.town, frame.camera, frame.stage);
  const drawn = drawList(frame.town, frame.camera, view, frame.tick, 0, {
    focus: frame.focus,
    standing: frame.standing,
    now: frame.at,
    ambient: frame.ambient,
  });
  const rects = figureRectsOf(withFiguresMoved(drawn, frame.offsets), "body");
  const middle = view.width / view.scale / 2;
  return new Map(
    [...rects].map(([slug, { x, y, width, height }]) => [
      slug,
      { x: x + width / 2 - middle, foot: y + height },
    ]),
  );
}
const at = (frame: TownFrame, slug: string) => seen(frame).get(slug) ?? { x: Number.NaN, foot: 0 };
const looks = (frame: TownFrame) =>
  [...(frame.standing ?? [])].map(([, stand]) => Math.sign(Math.round(stand.heading ?? 0)));

test("the creatures stand along the street before the open door, and only they take a press", async () => {
  const town = street();
  town.ask();
  const frame = await town.look(0);
  expect([...frame.stage.residentKeys]).toEqual([
    ["r1", "hatch-0"],
    ["r2", "hatch-1"],
    ["r3", "hatch-2"],
    ["r4", "hatch-3"],
  ]);
  const places = [...seen(frame).values()].map(({ x }) => x);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  // The door in the middle of the street stays free.
  expect(places.every((x) => Math.abs(x) > 20)).toBe(true);
  expect([...(frame.says ?? [])].map(([, line]) => line)).toEqual(figures.map(candidateLine));
  expect(candidateLine({ figure: "newfie", hue: "yellow" })).toBe("Newfie, in yellow");
  expect(drawTown(frame).hex.length).toBeGreaterThan(0);
  await expect(town.look(0, 5)).rejects.toThrow("Invalid town camera");
});

test("the one he looks at comes forward and the others look at it", async () => {
  const town = street();
  town.ask();
  await town.look(0);
  const second = await town.look(2_000);
  expect(at(second, "r2").foot).toBeGreaterThan(at(second, "r1").foot);
  const flag = JSON.stringify(second.town.cells);
  await town.look(2_050, 4);
  const fourth = await town.look(4_000, 4);
  const feet = seen(fourth);
  for (const slug of ["r1", "r2", "r3"])
    expect(feet.get(slug)?.foot).toBeLessThan(feet.get("r4")?.foot ?? 0);
  // The workshop flies the colour of the one he looks at.
  expect(JSON.stringify(fourth.town.cells)).not.toBe(flag);
  // The dragon's picture at rest looks left, the other three's right: all look toward the fourth.
  expect(looks(fourth)).toEqual([-1, -1, 1, 0]);
});

test("the one with a name nods, walks evenly to its door, and its light goes on", async () => {
  for (const place of [0, 1, 2, 3]) {
    const town = street();
    town.ask();
    await town.look(0, place + 1);
    const slug = `r${place + 1}`;
    const from = at(await town.look(2_000, place + 1), slug).x;
    town.go(place, 2_100);
    const nodding = await town.look(2_100 + nodMs - 50, place + 1);
    expect(at(nodding, slug).x).toBe(from);
    expect([...(nodding.says?.keys() ?? [])]).toEqual([slug]);
    const steps: number[] = [];
    let last = from;
    let home = 0;
    for (let now = 2_100 + nodMs; now < 7_000 && !home; now += 50) {
      const frame = await town.look(now, place + 1);
      const { x } = at(frame, slug);
      steps.push(x - last);
      last = x;
      const stand = frame.standing?.get(slug);
      if (stand && stand.stride === undefined && frame.offsets.get(slug)?.x === undefined)
        home = now;
    }
    expect(home).toBeGreaterThan(0);
    // Never a jump, and never a step back.
    const ahead = Math.sign(last - from);
    expect(steps.every((step) => step * ahead >= 0 && step * ahead <= 4)).toBe(true);
    const lit = async (now: number) => {
      const { town: seenTown } = await town.look(now, place + 1);
      return JSON.stringify([...(seenTown.illumination?.surfaces.values() ?? [])]);
    };
    const dark = await lit(home);
    expect(await lit(home + lightMs + 700)).not.toBe(dark);
    // Then the others are gone, as the street shows anyone who moves in.
    const alone = await town.look(home + aloneMs + 100, place + 1);
    expect([...(alone.standing?.keys() ?? [])]).toEqual([slug]);
    expect(alone.arrival?.change.kind).toBe("honour");

    // The town that knows it by name goes on with it standing at the very same place.
    const rest = await town.look(home + aloneMs + 3_000, place + 1);
    expect(rest.arrival).toBeUndefined();
    const one = hatchlings[place];
    const roster = [
      {
        name: "Moss",
        slug: "moss",
        conversation: "one",
        key: "moss",
        skin: creatureIds.findIndex((id) => id === one?.skin),
        seed: one?.seed,
        created: new Date().toISOString(),
      },
    ];
    const own = townFrames(roster, nobody, Date.now(), new WeakMap(), town.doings);
    const after = await own(request(home + aloneMs + 3_050, 0));
    expect(after.stage.residentKeys.get("r0")).toBe("moss");
    expect(after.arrival).toBeUndefined();
    expect(at(after, "r0")).toEqual(at(rest, slug));
  }
});

test("whoever stands before the door makes room for the one that lives there", async () => {
  const town = street();
  town.ask();
  await town.look(0, 4);
  const before = await town.look(2_000, 4);
  town.go(3, 2_100);
  await town.look(2_150, 4);
  const after = await town.look(5_600, 4);
  expect(Math.abs(at(after, "r1").x - at(before, "r4").x)).toBeLessThan(4);
  expect(at(after, "r2").x).toBe(at(before, "r2").x);
  expect(at(after, "r3").x).toBe(at(before, "r3").x);
});

test("a name that would not do brings it back to the street", async () => {
  const town = street();
  town.ask();
  await town.look(0, 3);
  const before = await town.look(2_000, 3);
  town.go(2, 2_100);
  await town.look(2_150, 3);
  await town.look(3_400, 3);
  town.ask();
  await town.look(3_450, 3);
  const again = await town.look(6_000, 3);
  expect(seen(again)).toEqual(seen(before));
  expect(again.says?.size).toBe(4);
});

test("with less movement asked for, every picture is the end of its move and none follows", async () => {
  const town = street(0);
  town.ask();
  const asked = await town.look(0, 2);
  expect([asked.dueAt, asked.at]).toEqual([undefined, undefined]);
  expect(at(asked, "r2").foot).toBeGreaterThan(at(asked, "r1").foot);
  town.go(1, 100);
  const gone = await town.look(150, 2);
  expect([...(gone.standing?.keys() ?? [])]).toEqual(["r2"]);
  expect([gone.dueAt, gone.arrival]).toEqual([undefined, undefined]);
});
