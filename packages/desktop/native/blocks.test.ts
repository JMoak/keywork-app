import { expect, test } from "bun:test";
import {
  deviceMatrix,
  drawList,
  figureRectsOf,
  kits,
  paintOrder,
  rasterView,
  ringMask,
  risingCells,
} from "../../habitat/src/block/index.ts";
import { paintTown, type TownHistory, townFrames, townStage } from "./blocks.ts";
import { session } from "./bridge.ts";
import { packPicture, townView } from "./picture.ts";
import { sampleSnapshot } from "./sample.ts";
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
  expect(initial.cadence).toBe(0);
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
    expect(frame.cadence).toBe(50);
    const lifts = risingCells(arrival.change, elapsed);
    expect([...lifts.values()]).toEqual(elapsed === 0 ? [30] : elapsed === 475 ? [-1] : []);
    const list = drawList(town, camera, view, tick, kit.colours[appearance].haze, {
      standing,
      now: at,
      lifts,
    });
    const base = packPicture(list, kit, appearance, tick, mode, size, 50);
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
  expect(rest.cadence).toBe(0);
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
  expect(start.cadence).toBe(125);
  expect((await stage([...room, 3999])).cadence).toBe(125);
  expect((await stage([...room, 4000])).cadence).toBe(0);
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
  expect([...bytes.subarray(cursor)]).toEqual([0x4d, 125]);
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
  expect(ended.cadence).toBe(0);
  const reduced = await next([...room, 0, 480, 640, 480, 0, 0, 0, 0, 0]);
  expect(reduced.offsets.size).toBe(0);
  expect(reduced.cadence).toBe(0);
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

test("the street centres until a selection or an outstanding ask needs the cropped edge", async () => {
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
    [asking, 3, "r1", 320],
  ] as const) {
    const frame = await stage([...command, chosen]);
    expect(frame.focus).toBe(focus);
    const view = townView(frame.town, 0, frame.stage);
    const list = drawList(frame.town, frame.camera, view, 0, 0, {
      focus: frame.focus,
      standing: frame.standing,
    });
    if (stage === asking) {
      const body = figureRectsOf(list, "body").get("r1");
      if (!body) throw new Error("Missing resident at the porch");
      expect(Math.abs((body.x + body.width / 2) * view.scale - 260)).toBeLessThanOrEqual(0.5);
    }
    expect(list.pivot.x * view.scale).toBe(centre);
    expect(Math.abs(centre - 260)).toBeLessThanOrEqual(view.pan?.x ?? 0);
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
    const view = townView(frame.town, frame.camera.eye, frame.stage);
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
    "",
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
    channel.receive("blocks 1 1 880 410 500 1000 2 0 0 0");
    await Bun.sleep(0);
    expect(lines.some((line) => line.startsWith("blocks\t1\t1\t70"))).toBe(true);
    expect(reads).toBe(0);
    channel.receive("blocks 1 2 880 410 500 1000 1 0 0 0");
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
