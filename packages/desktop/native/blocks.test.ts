import { describe, expect, setSystemTime, test } from "bun:test";
import {
  critterOf,
  deviceMatrix,
  drawList,
  figureReach,
  figureRectsOf,
  kits,
  paintOrder,
  rasterView,
  ringMask,
  risingCells,
} from "../../habitat/src/block/index.ts";
import { restAt, seedOf } from "../../ui/src/panes/stead/block/life.ts";
import { strideMs } from "../../ui/src/panes/stead/block/next-frame.ts";
import {
  type Ahead,
  paintTown,
  type TownFrame,
  type TownHistory,
  townFrames,
  townStage,
} from "./blocks.ts";
import { session } from "./bridge.ts";
import { createDoings } from "./doings.ts";
import { emptyMarket, marketAfterUse, plansOfStalls, sampleMarket } from "./market.ts";
import { edgeMarksOf, frontFigure, packPicture, townView } from "./picture.ts";
import { busyCast, sampleAt, sampleSnapshot } from "./sample.ts";
import type { Snapshot } from "./source.ts";
import { contactBook } from "./town.ts";
import { watch } from "./watch.ts";

const epoch = Date.parse("2026-12-17T12:00:00Z");
const stamp = new Date(epoch).toISOString();
const roster = ["moss", "wren"].map((slug, skin) => ({
  slug,
  skin,
  key: slug,
  conversation: slug,
  name: slug,
  created: stamp,
}));
const room = [640, 480, 0, 0, 0, 0, 0];

// A town with nothing on its way rests: its next frame is the soonest resident's next rest beat
// (a blink, a stretch or a look round), seconds off, never a running clock. Each resident's beats
// are seeded from its own key.
function restsUntilItsNextBeat(frame: TownFrame, residents: number) {
  const beats = Array.from({ length: residents }, (_, order) =>
    [false, true].map(
      (away) => restAt(seedOf(roster[order]?.key ?? ""), order, frame.clock, away).next,
    ),
  );
  expect(frame.dueAt).toBeDefined();
  const due = frame.dueAt ?? 0;
  expect(beats.some((pair) => pair.includes(due))).toBe(true);
  expect(due).toBeLessThanOrEqual(Math.min(...beats.map((pair) => Math.max(...pair))));
}

function emptyLive() {
  return {
    async *events() {
      yield* [];
    },
    async feedItems() {
      return { items: [], gone: [], seq: 0, folded: {}, more: false };
    },
  };
}

test("a new plot rises through the same stepped mask as Canvas, then releases the clock", async () => {
  const snapshot = { ...sampleSnapshot(1), items: [], live: emptyLive() };
  const initial = await townFrames(roster.slice(0, 1), snapshot, epoch)([...room, 0]);
  expect(initial.arrival).toBeUndefined();
  restsUntilItsNextBeat(initial, 1);
  const stage = townFrames(roster, snapshot, epoch);
  for (const elapsed of [0, 475, 900]) {
    const frame = await stage([...room, elapsed]);
    const {
      arrival,
      town,
      camera,
      view,
      kit,
      appearance,
      tick,
      mode,
      stage: size,
      standing,
      at,
    } = frame;
    if (!arrival) throw Error("Missing arrival");
    expect(arrival.change.kind).toBe("creature");
    // While the plot rises the town is drawn at least every stride.
    expect(frame.dueAt).toBeGreaterThan(frame.clock);
    expect(frame.dueAt).toBeLessThanOrEqual(frame.clock + strideMs);
    const lifts = risingCells(arrival.change, elapsed);
    expect([...lifts.values()]).toEqual(elapsed === 0 ? [30] : elapsed === 475 ? [-1] : []);
    const list = drawList(town, camera, view, tick, kit.colours[appearance].haze, {
      standing,
      now: at,
      lifts,
    });
    const due = Math.ceil((frame.dueAt ?? 0) - frame.clock);
    const base = packPicture(list, kit, appearance, tick, mode, size, due);
    const packed = paintTown(frame);
    expect(packed.startsWith(base)).toBe(true);
    const data = Buffer.from(packed.slice(base.length), "hex");
    const scale = data.readUInt16LE(4);
    expect(scale).toBe(rasterView(view).scale);
    const decoded: Uint8Array = Uint8Array.from(
      [...data.subarray(12)].flatMap((run) => Array((run & 63) + 1).fill(run >> 6)),
    );
    expect(decoded).toEqual(
      ringMask(
        arrival.ring,
        elapsed,
        Math.ceil(size.width / scale),
        Math.ceil(size.height / scale),
      ),
    );
  }
  const rest = await stage([...room, 1690]);
  expect(rest.arrival).toBeUndefined();
  restsUntilItsNextBeat(rest, 2);
});

test("a hand-off alone wakes the reader and the crossing lasts four seconds", async () => {
  const handoff = { from: "moss", to: "wren", count: 1, lastAt: stamp };
  const live = {
    ...emptyLive(),
    async *events() {
      yield {
        type: "creature.handoff" as const,
        id: 1,
        sessionId: "",
        ts: stamp,
        payload: { change: "counted" as const, handoff },
      };
    },
    async creatureHandoffs() {
      return [handoff];
    },
  };
  const snapshot: Snapshot = { ...sampleSnapshot(1), items: [], live };
  const changed: boolean[] = [];
  const finished = Promise.withResolvers<void>();
  const close = watch(
    snapshot,
    () => {
      throw Error("Unexpected feed update");
    },
    finished.resolve,
    (rosterChanged) => changed.push(rosterChanged),
  );
  await finished.promise;
  close();
  expect(changed).toEqual([false]);
  const stage = townFrames(roster, snapshot, epoch);
  const start = await stage([...room, 0]);
  expect(start.town.transfers?.length).toBe(1);
  // The crossing is drawn each stride for its four seconds, then the town rests.
  for (const frame of [start, await stage([...room, 3999])])
    expect((frame.dueAt ?? Number.POSITIVE_INFINITY) - frame.clock).toBeLessThanOrEqual(strideMs);
  restsUntilItsNextBeat(await stage([...room, 4000]), 2);
});

test("at each work beat the packet carries Canvas's exact body pixels and device transform", async () => {
  const snapshot = sampleSnapshot(1);
  const item = snapshot.items[0];
  if (!item) throw Error("Missing work");
  const stage = townFrames(
    roster.slice(0, 1),
    {
      ...snapshot,
      items: [
        {
          ...item,
          creature: "moss",
          session: "work",
          state: "working",
          stateAt: stamp,
          stale: false,
          putAwayAt: null,
        },
      ],
    },
    epoch,
  );
  const bodies = new Set<string>();
  for (const ms of [0, 125, 500, 625, 1000]) {
    const frame = await stage([...room, ms]);
    const { town, camera, view, tick, kit, appearance, standing, at } = frame;
    expect(tick).toBe(Math.floor((epoch + ms) / 125));
    const list = drawList(town, camera, view, tick, kit.colours[appearance].haze, {
      standing,
      now: at,
    });
    const body = list.quads.find((q) => q.figure && q.hit?.target.kind === "creature");
    if (!body || !("texture" in body.paint)) throw Error("Missing work pose");
    const packet = Buffer.from(paintTown(frame), "hex");
    const texture = body.paint.texture;
    bodies.add(texture.key);
    const i = packet.indexOf(texture.indices);
    expect(i).toBeGreaterThan(39);
    expect(packet.readUInt8(i - 7)).toBe(101);
    const matrix = Array.from({ length: 6 }, (_, j) => packet.readFloatLE(i - 39 + j * 4));
    expect(matrix).toEqual([...deviceMatrix(body, rasterView(view).scale, list.atRest)]);
  }
  expect(bodies.size).toBe(2);
});

test("the native caption table follows paint order and keeps UTF-8 marks apart from presses", async () => {
  const snapshot = sampleSnapshot(1);
  const item = snapshot.items[0];
  if (!item) throw Error("Missing work");
  const frame = await townFrames(
    roster.slice(0, 1),
    {
      ...snapshot,
      items: [
        {
          ...item,
          creature: "moss",
          title: "l’été",
          session: null,
          state: "working",
          stateAt: stamp,
          stale: false,
          putAwayAt: null,
        },
      ],
    },
    epoch,
  )([...room, 0]);
  const { town, camera, view, tick, kit, appearance, standing, at, stage } = frame;
  const list = drawList(town, camera, view, tick, kit.colours[appearance].haze, {
    standing,
    now: at,
  });
  const bytes = Buffer.from(packPicture(list, kit, appearance, tick, 0, stage, 125), "hex");
  const plain = { ...list, quads: list.quads.map(({ caption, ...quad }) => quad) };
  const base = packPicture(plain, kit, appearance, tick, 0, stage);
  expect(bytes.subarray(0, base.length / 2).toString("hex")).toBe(base);
  let cursor = base.length / 2;
  const short = () => {
    const value = bytes.readUInt16LE(cursor);
    cursor += 2;
    return value;
  };
  expect(bytes[cursor++]).toBe(0x54);
  const lines = Array.from({ length: short() }, () => {
    const length = short();
    const line = bytes.toString("utf8", cursor, cursor + length);
    cursor += length;
    return line;
  });
  expect(lines.some((line) => line.startsWith("moss · working on “l’été”"))).toBe(true);
  expect(lines.some((line) => line.includes("lit window"))).toBe(true);
  for (const { caption, hit, width, height } of paintOrder(list.quads)) {
    if (hit) expect(caption?.line).toBeTruthy();
    expect(lines[short() - 1]).toBe(caption?.line);
    if (!caption) continue;
    expect(short()).toBe(caption.areas?.length ?? 0);
    for (const area of caption.areas ?? []) {
      expect([short(), short(), short(), short()]).toEqual([
        area.x,
        area.y,
        area.width,
        area.height,
      ]);
      expect(area.x + area.width).toBeLessThanOrEqual(width);
      expect(area.y + area.height).toBeLessThanOrEqual(height);
      expect(lines[short() - 1]).toBe(area.line);
    }
  }
  // When the next frame is due: four bytes of milliseconds after this one.
  expect([...bytes.subarray(cursor)]).toEqual([0x4d, 125, 0, 0, 0]);
});

test("the open conversation's creature travels whole for its block, in a column it never leaves", async () => {
  const stage = townFrames(roster.slice(0, 1), sampleSnapshot(1), epoch);
  // The camera of the first frame, and the first resident chosen as the open conversation.
  const camera = [...room, 0, 480, 640, 480, 0, 0, 1, 0, 0, 1];
  const frame = await stage(camera);
  expect(frame.chosen).toBe("r0");
  const member = frame.town.cast.find((one) => one.slug === "r0");
  const name = member && critterOf(member.parts)?.figure.name;
  expect(name).toBe("cairn");
  expect(frame.reach).toBe(figureReach("cairn"));
  const with_ = Buffer.from(paintTown(frame), "hex");
  const without = Buffer.from(paintTown({ ...frame, chosen: undefined }), "hex");
  const extra = with_.length - without.length;
  // Its section sits after everything else the frame carries, before when the next is due.
  const at = without.length - 5;
  expect([...with_.subarray(0, at)]).toEqual([...without.subarray(0, at)]);
  expect(with_[at]).toBe(0x46);
  expect(with_[at + 1]).toBe(1);
  const width = with_.readUInt16LE(at + 6);
  const height = with_.readUInt16LE(at + 8);
  expect(with_[at + 10]).toBe(frame.reach);
  const colours = with_[at + 11] ?? 0;
  expect(extra).toBe(12 + 4 * colours + width * height);
  // Every pixel it draws lies within its reach either side of its foot.
  const footX = with_.readInt16LE(at + 2);
  const indices = with_.subarray(at + 12 + 4 * colours, at + 12 + 4 * colours + width * height);
  indices.forEach((index, i) => {
    if (index) expect(Math.abs((i % width) + 0.5 - footX)).toBeLessThanOrEqual(frame.reach);
  });
  expect([...with_.subarray(-5)]).toEqual([...without.subarray(-5)]);
  // Over the map it is the same creature in the same column, though the map shows none.
  const map = await stage([...room.slice(0, 4), 1, ...camera.slice(5)]);
  expect([map.chosen, map.reach]).toEqual(["r0", frame.reach]);
  const over = Buffer.from(paintTown(map), "hex");
  const bare = Buffer.from(paintTown({ ...map, figure: undefined }), "hex");
  expect(over.length).toBeGreaterThan(bare.length + 12);
});

test("the block's figure is the same for turn 0 and for any other turn and eye", async () => {
  const people = await contactBook(undefined).read();
  const opened = Date.parse("2026-12-17T12:00:00Z");
  const key = people[0]?.key ?? "";
  // The figure section of a frame: what the packet carries with the creature chosen and without.
  const figureIn = (frame: TownFrame) => {
    const shown = Buffer.from(paintTown(frame), "hex");
    const without = Buffer.from(paintTown({ ...frame, chosen: undefined }), "hex");
    return shown.subarray(without.length - 5, shown.length - 5).toString("hex");
  };
  // What the open conversation's creature does: it rests, listens while the keeper writes, nods
  // as his words reach it, works with a tool, greets as its reply lands, then rests again.
  const script: [number, (doings: ReturnType<typeof createDoings>) => void][] = [
    [2_000, (d) => d.write(key, true, opened + 2_000)],
    [3_400, (d) => d.sent(key, opened + 3_400)],
    [4_000, (d) => d.write(key, false, opened + 4_000)],
    [5_000, (d) => d.tool(key, { name: "read", subject: "invitation.md", since: opened + 5_000 })],
    [7_500, (d) => d.replied(key, opened + 7_500)],
  ];
  // Each view: the request's turn and eye, and the turn and eye it rests at (a glide between).
  const views = [
    [0, 0, 0, 0],
    [500, 0, 500, 0],
    [1000, 1000, 1000, 1000],
    [2500, 600, 3000, 1000],
    [3500, 1000, 3500, 1000],
  ];
  const played = new Map<string, string[]>();
  for (const [turn = 0, lift = 0, facing = 0, eye = 0] of views) {
    const doings = createDoings();
    const stage = townFrames(people, sampleSnapshot(1), opened, new WeakMap(), doings);
    const figures: string[] = [];
    let next = 0;
    for (let t = 0; t <= 11_000; t += 250) {
      while (script[next] && (script[next]?.[0] ?? Infinity) <= t) script[next++]?.[1](doings);
      const frame = await stage([
        640,
        480,
        turn,
        lift,
        0,
        0,
        0,
        1_000 + t,
        480,
        640,
        480,
        facing,
        eye,
        1,
        0,
        0,
        1,
      ]);
      expect(frame.chosen).toBe("r0");
      figures.push(figureIn(frame));
    }
    played.set(`turn ${turn} eye ${lift}`, figures);
  }
  const straight = played.get("turn 0 eye 0") ?? [];
  // It plays: its figure changes as it listens, nods, works and greets.
  expect(new Set(straight).size).toBeGreaterThan(4);
  expect(straight.every((figure) => figure.length > 24)).toBe(true);
  for (const [view, figures] of played) expect(figures, view).toEqual(straight);
});

test("only a fresh change moves the figure and reduced motion snaps to rest", async () => {
  const initial = sampleSnapshot(1);
  const item = initial.items[0];
  if (!item) throw Error("Missing feed item");
  const history: TownHistory = new WeakMap();
  const first = townFrames(roster, { ...initial, items: [] }, epoch, history);
  await first([...room, 0]);
  const snapshot = {
    ...initial,
    items: [{ ...item, state: "earned" as const, creature: "moss", stateAt: stamp }],
  };
  const stage = townFrames(roster, snapshot, epoch, history);
  expect((await stage([...room, 190])).offsets.get("r0")).toEqual({ x: 0, y: -4 });
  const next = townFrames(roster, snapshot, epoch + 250, history);
  const ended = await next([...room, 380]);
  expect(ended.offsets.size).toBe(0);
  restsUntilItsNextBeat(ended, 2);
  const reduced = await next([...room, 0, 480, 640, 480, 0, 0, 0, 0, 0]);
  expect(reduced.offsets.size).toBe(0);
  // With motion off nothing is ever due by itself.
  expect(reduced.dueAt).toBeUndefined();
});

test("system colours apply to one request and leave all three ordinary cameras unchanged", async () => {
  const stage = townFrames(roster, sampleSnapshot(1, false), epoch);
  const camera = [...room, 0, 480, 640, 480, 0, 0, 1, 0, 0, 0];
  const normal = await stage(camera);
  const before = paintTown(normal);
  expect(Buffer.from(before, "hex").readUInt32LE(4)).toBe(
    0xff000000 + Number.parseInt(normal.kit.colours.night.ground.slice(1), 16),
  );
  const contrast = await stage([...camera, 1, 15, 16777215, 1193046, 2105376]);
  expect(contrast.stage.forced).toEqual({
    Canvas: "#00000f",
    CanvasText: "#ffffff",
    Highlight: "#123456",
    GrayText: "#202020",
  });
  expect(Buffer.from(paintTown(contrast), "hex").readUInt32LE(4)).toBe(0xff00000f);
  for (const length of [17, 16, 8]) {
    expect(paintTown(await stage(camera.slice(0, length))) === before).toBe(true);
  }
  for (const extra of [
    [1, 0, 1, 2],
    [0, 0, 1, 2, 3],
    [1, 0, 1, 2, 0x1000000],
    [1, -1, 1, 2, 3],
    [1, 0, 1.5, 2, 3],
  ]) {
    await expect(stage([...camera, ...extra])).rejects.toThrow("Invalid town camera");
  }
});

test("each Habitat kit draws the same sample from four sides, level, isometric and over the map", async () => {
  const stage = townStage(await contactBook(undefined).read(), sampleSnapshot(1));
  for (const [style] of kits.entries()) {
    const paint = (turn: number, eye = 1000, map = 0, day = 0) =>
      stage([880, 410, turn, eye, map, style, day, 0]);
    const views = await Promise.all([
      paint(500),
      paint(1500),
      paint(2500),
      paint(3500),
      paint(0, 0),
      paint(500, 1000, 1),
      paint(500, 1000, 0, 1),
    ]);
    for (const frame of views) {
      const bytes = Buffer.from(frame, "hex");
      expect(bytes.readUInt16LE(0)).toBe(880);
      expect(bytes.readUInt16LE(2)).toBe(410);
      const count = bytes.readUInt16LE(8);
      expect(bytes.readUInt16LE(10 + count * 14)).toBeGreaterThan(0);
    }
    expect(new Set(views).size).toBe(views.length);
  }
  await expect(stage([4096, 4096, 0, 0, 0, 0, 0, 0])).rejects.toThrow("Invalid town camera");
});

test("the street centres until the open conversation, or with none an outstanding ask, needs the cropped edge", async () => {
  const people = await contactBook(undefined).read();
  const sample = sampleSnapshot(1, false);
  const quiet = townFrames(people, sample);
  const asking = townFrames(people, {
    ...sample,
    items: sample.items.map((item) =>
      item.creature === "Moss" ? { ...item, state: "needs-you", putAwayAt: null } : item,
    ),
  });
  const command = [520, 460, 0, 0, 0, 0, 0, 0, 460, 900, 590, 0, 0, 0, 0, 0];
  for (const [stage, chosen, focus, centre] of [
    [quiet, 0, undefined, 260],
    [quiet, 3, "r2", 352],
    [quiet, 2, "r1", 168],
    [asking, 0, "r1", 320],
    [asking, 3, "r2", 352],
  ] as const) {
    const frame = await stage([...command, chosen]);
    expect(frame.focus).toBe(focus);
    const view = townView(frame.town, frame.camera, frame.stage);
    const list = drawList(frame.town, frame.camera, view, 0, 0, {
      focus: frame.focus,
      standing: frame.standing,
    });
    if (stage === asking && chosen === 0) {
      const body = figureRectsOf(list, "body").get("r1");
      if (!body) throw new Error("Missing resident at the porch");
      expect(Math.abs((body.x + body.width / 2) * view.scale - 260)).toBeLessThanOrEqual(0.5);
    }
    if (focus) {
      // The creature in focus stands wholly in the pane.
      const body = figureRectsOf(list, "body").get(focus);
      if (!body) throw new Error(`Missing ${focus}`);
      expect(body.x * view.scale).toBeGreaterThanOrEqual(0);
      expect((body.x + body.width) * view.scale).toBeLessThanOrEqual(520);
    }
    if (stage === asking) {
      // The creature asking is in the pane, or past its edge with its mark there.
      const body = figureRectsOf(list, "body").get("r1");
      if (!body) throw new Error("Missing resident at the porch");
      const inView = body.x >= 0 && (body.x + body.width) * view.scale <= 520;
      const marks = edgeMarksOf(list, frame.marks, 520);
      expect(inView || marks.some((mark) => mark.state === "needs-you")).toBe(true);
    }
    expect(list.pivot.x * view.scale).toBe(centre);
    expect(Math.abs(centre - 260)).toBeLessThanOrEqual(view.pan?.x ?? 0);
  }
});

test("a cropped town never cuts a creature at its edge, and marks each one past it", async () => {
  const people = busyCast();
  const snapshot = sampleSnapshot(1, true, false);
  const frames = townFrames(people, snapshot);
  // The sky spans the whole window beside a wide town, or just the pane when stacked.
  for (const [width, height, sky] of [
    [600, 420, 600],
    [900, 700, 900],
    [1450, 1400, 1450],
    [1446, 1428, 2534],
    [900, 700, 1600],
  ] as const) {
    for (const chosen of [1, 5, 9, 14, people.length]) {
      const frame = await frames([
        ...[width, height, 0, 0, 0, 0, 0, 0, height, sky, height, 0, 0, 0, 0, 0],
        chosen,
      ]);
      const view = townView(frame.town, frame.camera, frame.stage);
      const list = drawList(frame.town, frame.camera, view, 0, 0, {
        focus: frame.focus,
        standing: frame.standing,
      });
      const across = width / view.scale;
      const where = `${width}x${height} with r${chosen - 1} open`;
      const marks = edgeMarksOf(list, frame.marks, width);
      let outside = 0;
      for (const [creature, body] of figureRectsOf(list, "body")) {
        const end = body.x + body.width;
        const inside = body.x >= 0 && end <= across;
        expect(inside || end <= 0 || body.x >= across, `${creature} cut at ${where}`).toBe(true);
        if (creature === frame.focus) expect(inside, `focus at ${where}`).toBe(true);
        if (!inside && frame.marks.has(creature)) outside++;
      }
      expect(marks).toHaveLength(outside);
      for (const mark of marks) expect(mark.edge === "left" || mark.edge === "right").toBe(true);
    }
  }
});

test("a maximised 4K pane enlarges whole pixels and an odd grid stays full size", async () => {
  const stage = townFrames(await contactBook(undefined).read(), sampleSnapshot(1));
  for (const [width, scale, step] of [
    [2304, 6, 3],
    [1800, 5, 1],
  ] as const) {
    const height = 2006;
    const frame = await stage([width, height, 0, 0, 0, 0, 0, 0, height, 3840, 2160, 0, 0, 0, 0, 0]);
    const view = townView(frame.town, frame.camera, frame.stage);
    expect([view.scale, view.step]).toEqual([scale, step]);
    const list = drawList(frame.town, frame.camera, view, 0, 0, { standing: frame.standing });
    const figures = list.quads.filter((q) => q.figure);
    expect(figures.length).toBeGreaterThanOrEqual(3);
    for (const figure of figures) {
      const canvas = deviceMatrix(figure, scale, list.atRest);
      const packed = deviceMatrix(figure, rasterView(view).scale, list.atRest);
      expect(packed.map((coordinate) => coordinate * step)).toEqual([...canvas]);
    }
    const bytes = Buffer.from(paintTown(frame), "hex");
    expect(bytes.readUInt16LE(0)).toBe(Math.ceil(width / step));
    expect(bytes.readUInt16LE(2)).toBe(Math.ceil(height / step));
  }
});

test("painted bodies carry the same resident keys across views, pans and shuffled paint order", async () => {
  const people = await contactBook(undefined).read();
  const shuffled = [...people.slice(1), ...people.slice(0, 1)];
  const director = townFrames(shuffled, sampleSnapshot(1), epoch);
  for (const [turn, lift] of [
    [0, 0],
    [500, 0],
    [0, 1000],
    [500, 1000],
  ] as const) {
    for (const [width, height, selected] of [
      [500, 460, 2],
      [1136, 974, 1],
      [2272, 1948, 3],
    ] as const) {
      const frame = await director([
        width,
        height,
        turn,
        lift,
        0,
        0,
        0,
        1500,
        height,
        width,
        height,
        turn,
        lift,
        0,
        0,
        0,
        selected,
      ]);
      const { town, camera, kit, view, appearance, tick, standing, focus } = frame;
      const list = drawList(town, camera, view, tick, kit.colours[appearance].haze, {
        standing,
        focus,
      });
      const packet = Buffer.from(paintTown(frame), "hex");
      let at = 10 + packet.readUInt16LE(8) * 14;
      expect(packet.readUInt16LE(at)).toBe(list.quads.length);
      at += 2;
      const bodies = new Map<number, string>();
      for (const q of paintOrder(list.quads)) {
        const hit = packet.readUInt8(at + 32);
        const texture = packet.readUInt16LE(at + 33);
        if (q.figure && q.hit?.target.kind === "creature") {
          expect(hit).toBeGreaterThan(100);
          expect(hit).toBeLessThanOrEqual(200);
          bodies.set(hit - 100, q.caption?.line ?? "");
        }
        at += 35;
        if (texture === 1) at += 4 + packet.readUInt16LE(at) * packet.readUInt16LE(at + 2);
        at += 1 + 4 * packet.readUInt8(at);
      }
      at += 2 + packet.readUInt16LE(at) * 14;
      // Edge marks for creatures past the pane's edge, when there are any.
      if (packet[at] === 0x45) at += 3 + packet.readUInt16LE(at + 1) * 14;
      expect(packet[at++]).toBe(0x4b);
      const keys = new Map<number, string>();
      for (let count = packet.readUInt8(at++); count > 0; count--) {
        const id = packet.readUInt8(at++);
        const length = packet.readUInt8(at++);
        keys.set(id, packet.toString("utf8", at, at + length));
        at += length;
      }
      expect(bodies.size).toBe(shuffled.length);
      expect(new Set(keys.values())).toEqual(new Set(shuffled.map((p) => p.key)));
      for (const [id, line] of bodies) {
        const person = shuffled.find((p) => p.key === keys.get(id));
        if (!person) throw new Error("unmatched creature");
        expect(line).toStartWith(person.name);
      }
    }
  }
});

test("the opening town crops only the street edges and keeps three complete pixel-grid silhouettes", async () => {
  const stage = townStage(await contactBook(undefined).read(), sampleSnapshot(1));
  for (const [width, dpr, crop] of [
    [644, 1, 0],
    [628, 1, 3],
    [500, 1, 67],
    [1288, 2, 0],
  ] as const) {
    const frame = await stage([
      width,
      586 * dpr,
      500,
      1000,
      0,
      0,
      0,
      1500,
      528 * dpr,
      1074 * dpr,
      660 * dpr,
      500,
      1000,
      1,
      0,
      0,
    ]);
    const packet = Buffer.from(frame, "hex");
    let at = 10 + packet.readUInt16LE(8) * 14;
    const count = packet.readUInt16LE(at);
    at += 2;
    const bodies = new Set<number>();
    let left: number = width,
      right = 0;
    for (let i = 0; i < count; i++) {
      const a = packet.readFloatLE(at),
        c = packet.readFloatLE(at + 8);
      const x = packet.readFloatLE(at + 16),
        y = packet.readFloatLE(at + 20);
      const w = packet.readFloatLE(at + 24),
        h = packet.readFloatLE(at + 28);
      const hit = packet.readUInt8(at + 32),
        texture = packet.readUInt16LE(at + 33);
      left = Math.min(left, x + Math.min(0, a * w) + Math.min(0, c * h));
      right = Math.max(right, x + Math.max(0, a * w) + Math.max(0, c * h));
      if (hit > 100 && hit <= 200) {
        // A 1x1 marker here would mean a wall or lamppost crossed a resident.
        expect(w).toBeGreaterThan(1);
        expect([a, packet.readFloatLE(at + 12)]).toEqual([dpr, dpr]);
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + dpr * w).toBeLessThanOrEqual(width);
        expect(y + dpr * h).toBeLessThanOrEqual(586 * dpr);
        bodies.add(hit);
      }
      at += 35;
      if (texture === 1) at += 4 + packet.readUInt16LE(at) * packet.readUInt16LE(at + 2);
      at += 1 + 4 * packet.readUInt8(at);
    }
    expect(bodies).toEqual(new Set([101, 102, 103]));
    if (crop) {
      expect(Math.ceil(-left)).toBe(crop);
      expect(Math.ceil(right - width)).toBe(crop);
    } else {
      expect(left).toBeGreaterThan(0);
      expect(right).toBeLessThan(width);
    }
  }
});

test("the resident looks up without moving the sky, and respects reduced motion", async () => {
  const people = await contactBook(undefined).read();
  const stage = townStage(people, sampleSnapshot(1));
  const room = [640, 550, 500, 1000, 0, 0, 0, 0, 492, 1088, 695, 500, 1000];
  const still = await stage([...room, 1, 0, 0]);
  const greeting = await stage([...room, 1, 1, 4]);
  const sky = (data: string) => {
    const packet = Buffer.from(data, "hex");
    return packet.subarray(0, 10 + 14 * packet.readUInt16LE(8));
  };
  expect(sky(greeting)).toEqual(sky(still));
  expect(greeting === still).toBe(false);
  expect((await stage([...room, 1, 0, 0])) === still).toBe(true);
  expect((await stage([...room, 0, 1, 4])) === (await stage([...room, 0, 0, 0]))).toBe(true);
  await expect(stage([...room, 1, people.length + 1, 0])).rejects.toThrow("Invalid town camera");
  await expect(stage([...room, 1, 1, 5])).rejects.toThrow("Invalid town camera");
  await expect(stage([...room.slice(0, 8), 551, ...room.slice(9), 1, 1, 1])).rejects.toThrow(
    "Invalid town camera",
  );
});

test("map reads are on demand and a delayed census never paints over a new roster", async () => {
  const gate = Promise.withResolvers<never>();
  const lines: string[] = [];
  let reads = 0;
  const channel = session(
    "folder",
    (line) => lines.push(line),
    async () => ({
      ...sampleSnapshot(1),
      census: () => {
        reads++;
        return gate.promise;
      },
    }),
  );
  try {
    channel.receive("refresh");
    await Bun.sleep(0);
    channel.receive("blocks 1 1 0 1 - 880 410 500 1000 2 0 0 0");
    await Bun.sleep(0);
    expect(lines.some((line) => line.startsWith("blocks\t1\t1\t70"))).toBe(true);
    expect(reads).toBe(0);
    channel.receive("blocks 1 2 64 1 - 880 410 500 1000 1 0 0 0");
    expect(reads).toBe(1);
    channel.receive("refresh");
    gate.reject(new Error("Unavailable"));
    await Bun.sleep(0);
    expect(lines.filter((line) => line.startsWith("blocks\t"))).toHaveLength(1);
    expect(lines).toContain("town\t2\t0");
  } finally {
    channel.dispose();
  }
});

test("a new feed for the same roster keeps time and an older stage cannot rewind it", async () => {
  const people = await contactBook(undefined).read();
  const history: TownHistory = new WeakMap();
  const epoch = Date.parse("2026-12-15T10:00:00Z");
  const camera = [640, 550, 0, 0, 0, 0, 0];
  const first = townFrames(people, sampleSnapshot(1), epoch, history);
  expect((await first([...camera, 1500])).at).toBe(epoch);
  const next = townFrames(people, sampleSnapshot(2), epoch + 360, history);
  expect((await next([...camera, 2000])).at).toBe(epoch + 500);
  await expect(first([...camera, 2500])).rejects.toThrow("Superseded town");
  const changed = townFrames([...people], sampleSnapshot(3), epoch + 700, history);
  expect((await changed([...camera, 2500])).at).toBe(epoch + 700);
});

test("an answered asker nods at the porch, then walks home, and its row has left needs-you", async () => {
  const people = await contactBook(undefined).read();
  const history: TownHistory = new WeakMap();
  const doings = createDoings();
  const opened = Date.parse("2026-12-17T12:00:00Z");
  const camera = [640, 480, 0, 0, 0, 0, 0];
  // The window's clock reads 1000 as the town opens; a frame at `t` is drawn for opened + t - 1000.
  const quiet = await townFrames(
    people,
    sampleSnapshot(1, false, false),
    opened,
    history,
    doings,
  )([...camera, 1000]);
  const asked = sampleSnapshot(2, false, true);
  const asker = people.findIndex((person) => person.name === asked.items[0]?.creature);
  const slug = `r${asker}`;
  const key = people[asker]?.key ?? "";
  const home = quiet.standing?.get(slug);
  const asking = townFrames(people, asked, opened + 1000, history, doings);
  // It walks over to the porch and waits there.
  await asking([...camera, 2_000]);
  const porch = (await asking([...camera, 20_000])).standing?.get(slug);
  if (!home || !porch) throw new Error("Missing asker");
  expect([porch.x, porch.z]).not.toEqual([home.x, home.z]);
  // The keeper answers: the feed no longer shows the ask.
  doings.answered(key, opened + 19_100);
  const settled = sampleSnapshot(3, false, false);
  expect(settled.items.some((item) => item.state === "needs-you")).toBe(false);
  const answered = townFrames(people, settled, opened + 19_150, history, doings);
  const at = async (t: number) => {
    const frame = await answered([...camera, t]);
    return { frame, stand: frame.standing?.get(slug), nod: frame.offsets.get(slug) };
  };
  // It stays at the porch for its nod, and the town says when the nod is over.
  const nodding = [];
  for (let t = 20_200; t < 21_190; t += 50) nodding.push(await at(t));
  for (const { stand } of nodding) expect([stand?.x, stand?.z]).toEqual([porch.x, porch.z]);
  expect(nodding.some(({ nod }) => (nod?.y ?? 0) > 0)).toBe(true);
  expect(nodding.every(({ frame }) => (frame.dueAt ?? Infinity) <= opened + 19_190 + 1_000)).toBe(
    true,
  );
  // Then it walks home, and rests there.
  const walking = [];
  for (let t = 21_200; t <= 26_000; t += 100) walking.push(await at(t));
  expect(walking.some(({ stand }) => stand?.x !== porch.x && stand?.x !== home.x)).toBe(true);
  const last = walking.at(-1)?.stand;
  expect([last?.x, last?.z]).toEqual([home.x, home.z]);
  expect(walking.every(({ nod }) => nod === undefined)).toBe(true);
});

test("a turn is drawn ahead step by step, so the window plays it without asking", async () => {
  const stage = townStage(await contactBook(undefined).read(), sampleSnapshot(1));
  // Turning from the first side to the second, the eye low, the window in front.
  const turning = (motion: number) =>
    [880, 410, 0, 0, 0, 0, 0, 2000, 410, 880, 410, 1000, 0, motion, 0, 0, 0] as const;
  const later: Ahead[] = [];
  const first = await stage(turning(1), 1, 0, 16, 0, (picture) => later.push(picture));
  expect(Buffer.from(first, "hex").readUInt16LE(0)).toBe(880);
  const steps = later.filter((picture) =>
    [60, 120, 180, 240, 300, 360].includes(picture.at - 2000),
  );
  expect(steps.map((picture) => picture.at - 2000)).toEqual([60, 120, 180, 240, 300, 360]);
  // Quick at first and settling, at its new side by the last step, never past it.
  const turns = steps.map((picture) => picture.turn);
  for (const [i, turn] of turns.entries()) expect(turn).toBeGreaterThanOrEqual(turns[i - 1] ?? 0);
  expect(turns.at(-1)).toBe(1000);
  expect(Math.max(...later.map((picture) => picture.turn))).toBe(1000);
  // In order of time, within two seconds, never more than the window asked for.
  for (const [i, picture] of later.entries())
    expect(picture.at).toBeGreaterThan(later[i - 1]?.at ?? 2000);
  expect(later.at(-1)?.at).toBeLessThanOrEqual(4000);
  expect(later.length).toBeLessThanOrEqual(15);
  // Each later picture is drawn over the one before it: the window holds that one by then.
  for (const [i, picture] of later.entries()) {
    const bytes = Buffer.from(picture.hex, "hex");
    if (bytes.readUInt16LE(0) === 0) expect(bytes.readUInt32LE(2)).toBe(64 + i);
  }
  // A window that asks for one picture, or plays no motion, is sent one.
  const one: Ahead[] = [];
  await stage(turning(1), 2, 0, 1, 0, (picture) => one.push(picture));
  await stage(turning(0), 3, 0, 16, -1, (picture) => one.push(picture));
  expect(one).toEqual([]);
});

test("a creature at work is drawn ahead, each picture as the window would be sent it asking", async () => {
  setSystemTime(new Date("2026-12-21T20:00:00Z"));
  const people = await contactBook(undefined).read();
  const pip = people[0];
  if (!pip) throw new Error("No sample creature");
  const at = Date.now();
  const doings = createDoings();
  doings.tool(pip.key, { name: "bash", subject: "bun test", since: at }, at);
  const snapshot = sampleSnapshot(1);
  const working = { ...snapshot, items: sampleAt(snapshot.items, pip.name, "working", at) };
  // Two readers of the same town, each with its own motion: one draws ahead, one is asked for
  // each moment in turn.
  const ahead = townStage([...people], working, doings);
  const asked = townStage([...people], working, doings);
  setSystemTime();
  const request = (ms: number) => [880, 410, 0, 0, 0, 0, 0, ms, 410, 880, 410, 0, 0, 1, 0, 0, 1];
  const later: Ahead[] = [];
  const first = await ahead(request(2000), 1, 0, 16, -1, (picture) => later.push(picture));
  // Its clip plays on from what the reader knows: a run of pictures, each at its own time, within
  // two seconds, never more than the window asked for.
  expect(later.length).toBeGreaterThan(4);
  expect(later.length).toBeLessThanOrEqual(15);
  for (const [i, picture] of later.entries())
    expect(picture.at).toBeGreaterThan(later[i - 1]?.at ?? 2000);
  expect(later.at(-1)?.at).toBeLessThanOrEqual(4000);
  // Each is the picture the window would be sent asking at that moment, over the one before it.
  expect(await asked(request(2000), 1, 0, 1, -1)).toBe(first);
  for (const [i, picture] of later.entries()) {
    const sent = await asked(request(picture.at), i + 2, (i + 1) * 64, 1, -1);
    // The part names the picture it is drawn over (its serial), then carries the same areas.
    expect(sent.slice(12), `at ${picture.at}`).toBe(picture.hex.slice(12));
  }
  expect(new Set(later.map((picture) => picture.hex.slice(12))).size).toBeGreaterThan(2);
});

test("a window that says what it holds is sent only the areas that changed since", async () => {
  // A fixed clock: what changes between two frames depends on where the town's beats fall.
  setSystemTime(new Date("2026-12-21T20:00:00Z"));
  const stage = townStage(await contactBook(undefined).read(), sampleSnapshot(1));
  setSystemTime();
  // A resting town by night, its mill turning: the camera's motion field is 1, in front.
  const at = (ms: number) => [880, 410, 0, 0, 0, 0, 0, ms, 410, 880, 410, 0, 0, 1, 0, 0, 0];
  const whole = Buffer.from(await stage(at(2000), 1, 0), "hex");
  expect(whole.readUInt16LE(0)).toBe(880);
  // The next frame, after one ambient step: a part, against the picture of serial 1.
  const part = Buffer.from(await stage(at(2250), 2, 64), "hex");
  expect(part.readUInt16LE(0)).toBe(0);
  expect(part.readUInt32LE(2)).toBe(64);
  const count = part.readUInt16LE(6);
  expect(count).toBeGreaterThan(0);
  const areas = Array.from({ length: count }, (_, i) =>
    [0, 1, 2, 3].map((k) => part.readUInt16LE(8 + 8 * i + 2 * k)),
  );
  for (const [left = 0, top = 0, width = 0, height = 0] of areas) {
    expect(width * height).toBeGreaterThan(0);
    expect(left + width).toBeLessThanOrEqual(880);
    expect(top + height).toBeLessThanOrEqual(410);
  }
  const covered = areas.reduce((sum, [, , w = 0, h = 0]) => sum + w * h, 0);
  expect(covered).toBeLessThan(880 * 410 * 0.1);
  // The picture inside follows the header whole-sized, and is far smaller than the whole.
  expect(part.readUInt16LE(8 + 8 * count)).toBe(880);
  expect(part.length).toBeLessThan(whole.length / 2);
  // A picture the stage never sent, or one it no longer keeps, is answered whole.
  const unknown = Buffer.from(await stage(at(2500), 3, 99), "hex");
  expect(unknown.readUInt16LE(0)).toBe(880);
  // A turned camera changes nearly everything: whole again.
  const turned = Buffer.from(
    await stage([880, 410, 1000, 0, 0, 0, 0, 2750, 410, 880, 410, 1000, 0, 1, 0, 0, 0], 4, 192),
    "hex",
  );
  expect(turned.readUInt16LE(0)).toBe(880);
});

/** What a press takes on each face of a whole picture. */
function hitsOf(picture: Buffer): number[] {
  let at = 10 + 14 * picture.readUInt16LE(8);
  const faces = picture.readUInt16LE(at);
  at += 2;
  return Array.from({ length: faces }, () => {
    const hit = picture.readUInt8(at + 32);
    const texture = picture.readUInt16LE(at + 33);
    at += 35;
    if (texture === 1) at += 4 + picture.readUInt16LE(at) * picture.readUInt16LE(at + 2);
    at += 1 + 4 * picture.readUInt8(at);
    return hit;
  });
}

describe("the market in the window's town", () => {
  const plans = () => {
    const doings = createDoings();
    doings.market = sampleMarket(epoch);
    return doings;
  };
  const views = [
    ["the street", 0, 0],
    ["the street from behind", 2000, 0],
    ["the raised corner", 500, 1000],
    ["the raised front", 0, 1000],
    ["the raised side", 1000, 1000],
  ] as const;

  test.each(views)(
    "costs no creature its place, in panes of every width: %s",
    async (_name, turn, lift) => {
      const people = await contactBook(undefined).read();
      const without = townFrames(people, sampleSnapshot(1), epoch);
      const withMarket = townFrames(people, sampleSnapshot(1), epoch, new WeakMap(), plans());
      const bodies = async (stage: typeof without, width: number, height: number) => {
        const frame = await stage([
          ...[width, height, turn, lift, 0, 0, 0, 0],
          ...[height, width, height, turn, lift, 0, 0, 0],
        ]);
        const view = townView(frame.town, frame.camera, frame.stage);
        const list = drawList(frame.town, frame.camera, view, 0, 0, { standing: frame.standing });
        return { scale: view.scale, rects: figureRectsOf(list, "body") };
      };
      for (const height of [460, 1100])
        for (let width = 360; width <= 2600; width += 280) {
          const before = await bodies(without, width, height);
          const after = await bodies(withMarket, width, height);
          expect(after.scale).toBe(before.scale);
          for (const [slug, rect] of before.rects) {
            const inView = (x: number, wide: number) =>
              x >= 0 && (x + wide) * before.scale <= width;
            if (!inView(rect.x, rect.width)) continue;
            const now = after.rects.get(slug);
            expect(now && inView(now.x, now.width)).toBe(true);
          }
        }
    },
  );

  test("stands wholly in view beside the town once a pane has room for both", async () => {
    const people = await contactBook(undefined).read();
    const stage = townFrames(people, sampleSnapshot(1), epoch, new WeakMap(), plans());
    const frame = await stage([2560, 520, 0, 0, 0, 0, 0, 0, 500, 2560, 520, 0, 0, 0, 0, 0]);
    const view = townView(frame.town, frame.camera, frame.stage);
    const list = drawList(frame.town, frame.camera, view, 0, 0, { standing: frame.standing });
    const spans = list.quads.flatMap(({ matrix, width }) => [matrix[4], matrix[4] + width]);
    const market = list.quads.filter(({ hit }) => hit?.target.kind === "market");
    expect(market.length).toBeGreaterThan(0);
    for (const { matrix, width } of market) {
      expect(matrix[4]).toBeGreaterThan(0);
      expect((matrix[4] + width) * view.scale).toBeLessThan(2560);
    }
    const middle = (Math.min(...spans) + Math.max(...spans)) / 2;
    expect(Math.abs(middle * view.scale - 1280)).toBeLessThan(6 * view.scale);
  });

  test("a press on a stall names its plan, and one with no reading yet takes none", async () => {
    const people = await contactBook(undefined).read();
    const hits = async (doings: ReturnType<typeof plans>) => {
      const stage = townStage(people, sampleSnapshot(1), doings);
      const hex = await stage([2560, 520, 0, 0, 0, 0, 0, 0, 500, 2560, 520, 0, 0, 0, 0, 0]);
      return hitsOf(Buffer.from(hex, "hex")).filter((hit) => hit >= 203);
    };
    expect(new Set(await hits(plans()))).toEqual(new Set([203, 204]));
    const doings = plans();
    const [claude, codex] = doings.market?.standings ?? [];
    if (!claude || !codex) throw new Error("The sample market has two stalls");
    doings.market = {
      ...emptyMarket,
      standings: [{ ...claude, limit: undefined, open: false }, codex],
    };
    expect(plansOfStalls(doings.market)).toEqual([undefined, 0]);
    expect(new Set(await hits(doings))).toEqual(new Set([203]));
  });

  test("is built again only when something on it changes", async () => {
    const people = await contactBook(undefined).read();
    const doings = plans();
    const stage = townFrames(people, sampleSnapshot(1), epoch, new WeakMap(), doings);
    const at = (elapsed: number) => stage([1600, 520, 0, 0, 0, 0, 0, elapsed]);
    const first = await at(0);
    const trade = first.town.trade;
    expect((await at(40)).town.trade).toBe(trade);
    doings.market = marketAfterUse(doings.market ?? emptyMarket, {
      plan: "claude",
      creature: people[0]?.key ?? "",
      at: first.clock,
    });
    const flying = await at(80);
    expect(flying.town.trade?.sales).toHaveLength(1);
    expect((flying.dueAt ?? Number.POSITIVE_INFINITY) - flying.clock).toBeLessThanOrEqual(50);
    expect((await at(120)).town.trade).toBe(flying.town.trade);
  });
});

test("the open job's creature stands at the message box over the map as well, as large as ever", async () => {
  const people = await contactBook(undefined).read();
  const draw = townFrames(people, sampleSnapshot(1), epoch);
  const at = (mode: number) => [1280, 400, 0, 0, mode, 0, 0, 0, 400, 1280, 400, 0, 0, 1, 0, 0, 1];
  const [town, map] = [await draw(at(0)), await draw(at(1))];
  for (const frame of [town, map]) {
    expect(frame.chosen).toBe("r0");
    const part = frame.figure;
    if (!part) throw new Error("no figure");
    const own = frontFigure(part.town, part.standing, "r0", frame.reach, frame.at, 0, undefined);
    expect(own?.id).toBe(1);
    expect(own?.quads.length).toBeGreaterThan(0);
  }
  expect(map.reach).toBe(town.reach);
  // With no job open there is none.
  expect((await draw([...at(1).slice(0, 16), 0])).figure).toBeUndefined();
});
