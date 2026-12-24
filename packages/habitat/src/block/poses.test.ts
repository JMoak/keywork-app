import { expect, it } from "vitest";
import { type CreatureReading, creatureReading } from "../creature/semantic.ts";
import { raisedEye, restCamera } from "./camera.ts";
import { castItems, squareOn } from "./cast.ts";
import { deliveriesAt } from "./delivery.ts";
import { drawList, frameIndex, moves, viewOf, walkerAt } from "./draw-list.ts";
import type { FigureName } from "./figure-art.ts";
import { critterOf } from "./figures.ts";
import { firstKit } from "./kits/index.ts";
import { finial } from "./kits/sketch/deco.ts";
import { antenna, flag, fountain } from "./kits/sketch/props.ts";
import { placed } from "./kits/sketch/shapes.ts";
import type { BlockWorld } from "./model.ts";
import { poseFrame } from "./poses.ts";
import { blockScene, nextSceneChange } from "./scene.ts";
import { noon, sketchTown, slugOf } from "./testing.ts";

const state = sketchTown(1);
const slug = slugOf(0);
const reading = creatureReading(state, slug, noon);
const carrier = reading.carrier;
if (!carrier) throw new Error("Missing working thread");

function actor(read: CreatureReading, quiet = false) {
  const { world } = blockScene(
    { ...state, threads: {}, mills: {} },
    {
      kit: firstKit,
      appearance: "day",
      now: noon,
      readings: { [slug]: read },
      porch: { quiet, note: false },
    },
  );
  const name = critterOf(world.cast[0]?.parts ?? world.walkers[0]?.parts ?? [])?.figure
    .name as FigureName;
  const frame = (ms: number, walking = false) => {
    const stand = new Map([[slug, { x: 0, z: 0, heading: 0, ...(walking ? { stride: 1 } : {}) }]]);
    const tick = 17 + Math.floor(ms / 125);
    const body = castItems(deliveriesAt(world, noon + ms), stand, squareOn, noon + ms, tick)[0]
      ?.parts[0];
    if (!body || !("sprite" in body)) throw new Error("Missing body");
    return body.sprite.frames[frameIndex(body.sprite, tick)]?.key;
  };
  return { world, frame, pose: (index: number) => poseFrame(name, index).key };
}

it("rests without a loop and wakes only for a fact that will change", () => {
  const idle = { ...reading, state: "idle" as const, carrier: undefined, lamps: 0 };
  const quiet = actor(idle, true);
  expect(quiet.frame(0)).toBe(quiet.pose(11));
  expect(quiet.frame(24000)).toBe(quiet.frame(0));
  expect(moves(quiet.world, noon)).toBe(false);
  const paused = actor({ ...idle, state: "paused" });
  expect(paused.frame(125)).toBe(paused.pose(13));
  expect(moves(paused.world, noon)).toBe(false);
  const aged = { ...state, threads: {}, mills: {} };
  expect(nextSceneChange(aged, noon + 100 * 86400000)).toBeUndefined();
  expect(nextSceneChange(state, noon)).toEqual(carrier?.staleAt);
});

it("moves the flags with activity without letting decorations keep the town awake", () => {
  const { world } = actor(reading);
  const props = [flag(), finial(0), antenna(), fountain()];
  const cells = world.cells.map((cell) => ({
    ...cell,
    items: [{ what: "roof", x: 0, z: 0, parts: props.map((art) => placed(art, 0, 0, 0)) }],
  }));
  const street = { ...world, cells };
  const view = viewOf(street, 1008, 580, raisedEye);
  const shown = (working: boolean) => {
    const scene = working ? street : { ...street, cast: [] };
    expect(moves(scene, noon)).toBe(working);
    const quads = drawList(scene, restCamera(0, raisedEye), view, 7).quads;
    return props.map((art) =>
      art.frames.findIndex((frame) =>
        quads.some((q) => "texture" in q.paint && q.paint.texture === frame),
      ),
    );
  };
  expect(shown(true)).toEqual([1, 2, 0, 0]);
  expect(shown(false)).toEqual([0, 0, 0, 0]);
});

it("works with the tool at hand, stumbles once, and steps through the walk", () => {
  for (const [name, index] of [
    ["read", 12],
    ["write", 14],
    ["bash", 8],
  ] as const) {
    const { frame, pose } = actor({
      ...reading,
      carrier: {
        ...carrier,
        tool: { name, callId: "call", since: new Date(noon).toISOString() },
        stumbledAt: new Date(noon).toISOString(),
      },
    });
    expect(frame(0)).toBe(pose(22));
    expect(frame(499)).toBe(pose(22));
    expect(frame(500)).toBe(pose(name === "read" ? index : index + 1));
    expect(frame(1000)).toBe(pose(index));
    expect(new Set([0, 125, 250, 375].map((ms) => frame(ms, true))).size).toBe(4);
  }
});

it("rings then waits, and celebrates only during the three seconds after a reply", () => {
  const ask = actor({ ...reading, state: "porch", carrier: { ...carrier, since: noon } });
  expect(ask.frame(1499)).toBe(ask.pose(19));
  expect(ask.frame(1500)).toBe(ask.pose(20));
  const done = actor({
    ...reading,
    state: "back",
    lamps: 0,
    carrier: {
      ...carrier,
      back: { at: new Date(noon).toISOString(), preview: "", report: undefined, crate: false },
    },
  });
  expect(done.frame(0)).toBe(done.pose(21));
  expect(moves(done.world, noon + 2999)).toBe(true);
  expect(done.frame(3000)).toBe(done.pose(20));
  expect(moves(done.world, noon + 3000)).toBe(false);
});

it("carries one crate to the porch, sets it down once and then stays there", () => {
  const delivery = actor({
    ...reading,
    state: "back",
    lamps: 0,
    carrier: {
      ...carrier,
      back: { at: new Date(noon).toISOString(), preview: "", report: undefined, crate: true },
    },
  });
  const [walker] = delivery.world.walkers;
  if (!walker) throw new Error("Missing delivery");
  const trip = walker.arrives - noon;
  expect(walkerAt(walker, 0)).toEqual(walker.path[0]);
  expect(walkerAt(walker, trip)).toEqual(walker.path.at(-1));
  expect(deliveriesAt(delivery.world, walker.arrives - 1).walkers).toHaveLength(1);
  expect(delivery.frame(trip)).toBe(delivery.pose(18));
  expect(delivery.frame(trip + 1000)).toBe(delivery.pose(21));
  expect(moves(delivery.world, walker.arrives + 3999)).toBe(true);
  expect(moves(delivery.world, walker.arrives + 4000)).toBe(false);
  expect(delivery.frame(trip + 4000)).toBe(delivery.pose(20));
  expect(deliveriesAt(delivery.world)).toBe(deliveriesAt(delivery.world, noon + 86400000));
});

it("looks round through each figure's own turnaround, the beat past both sheets", async () => {
  const { figureNames } = await import("./figure-art.ts");
  const { poseSprite } = await import("./poses.ts");
  for (const name of figureNames) {
    // Beat 24 + n is aspect n of the turnaround, coloured with the figure's own legend.
    const front = poseFrame(name, 24);
    const back = poseFrame(name, 28);
    expect(front.key).not.toBe(back.key);
    expect(front.roles.every((role) => !role.startsWith("pose."))).toBe(true);
    expect(() => poseFrame(name, 32)).toThrow(`Missing ${name} turn 8`);
    // The look clip draws one turnaround frame for each gaze turn, all from the same figure.
    const look = poseSprite(name, "look", false);
    expect(look.frames).toHaveLength(8);
    expect(new Set(look.frames.map((frame) => frame.key)).size).toBe(8);
  }
});

it("holds a cued tick still and does not count it as moving", () => {
  const { world } = actor({ ...reading, state: "idle", carrier: undefined });
  const member = world.cast[0];
  if (!member) throw new Error("Missing resident");
  const at = noon + 5000;
  const held = {
    ...world,
    walkers: [],
    transfers: [],
    cells: [],
    cast: [{ ...member, cue: { pose: "idle" as const, from: at - 1000, until: at + 1, index: 8 } }],
  };
  const stand = new Map([[slug, { x: 0, z: 0, heading: 0 }]]);
  const shown = (tick: number) => {
    const body = castItems(held, stand, squareOn, at, tick)[0]?.parts[0];
    if (!body || !("sprite" in body)) throw new Error("Missing body");
    return body.sprite.frames[frameIndex(body.sprite, tick)]?.key;
  };
  // Tick 8 of the rest clip is its blink, whatever the clock says.
  expect(shown(40)).toBe(shown(41));
  expect(shown(40)).toBe(poseFrame(critterOf(member.parts)?.figure.name as FigureName, 1).key);
  expect(moves(held, at)).toBe(false);
  // The same clip left running moves the town again.
  const running: BlockWorld = {
    ...held,
    cast: [{ ...member, cue: { pose: "idle", from: at - 1000, until: at + 1 } }],
  };
  expect(moves(running, at)).toBe(true);
});
