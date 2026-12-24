import { expect, test } from "bun:test";
import {
  cornerTurn,
  drawList,
  paintOrder,
  raisedEye,
  silhouetteOf,
} from "../../habitat/src/block/index.ts";
import { paintTown, townFrames } from "./blocks.ts";
import { createDoings } from "./doings.ts";
import { sampleMarket } from "./market.ts";
import { edgeMarkPatches, townView, windowDayGround } from "./picture.ts";
import { busyCast, sampleSnapshot } from "./sample.ts";
import { contactBook } from "./town.ts";

test("contrast packets keep the four system colours, face outlines and each call for attention", async () => {
  const snapshot = sampleSnapshot(1, false);
  const stage = townFrames(
    await contactBook(undefined).read(),
    {
      ...snapshot,
      items: snapshot.items.map((item) => ({
        ...item,
        state:
          item.creature === "Moss"
            ? "working"
            : item.creature === "Osk"
              ? "needs-you"
              : "delivered",
        session: item.creature,
      })),
    },
    Date.parse("2026-12-17T12:00:00Z"),
  );
  for (const [day, canvas, text, highlight, gray] of [
    [0, 0, 0xffffff, 0x123456, 0x202020],
    [1, 0xfedcba, 0x010203, 0x0000ff, 0x656565],
  ] as const) {
    const camera = [1108, 900, 0, 0, 0, 0, day, 0, 900, 1108, 900, 0, 0, 0, 0, 0, 0];
    const frame = await stage([...camera, 1, canvas, text, highlight, gray]);
    const { town, camera: eye, view, kit, appearance, standing, focus } = frame;
    const list = drawList(town, eye, view, 0, kit.colours[appearance].haze, { standing, focus });
    const packet = Buffer.from(paintTown(frame), "hex");
    const seen = new Set<number>();
    const colour = (offset: number) => {
      const value = packet.readUInt32LE(offset);
      seen.add(value);
      return value;
    };
    expect(colour(4)).toBe(0xff000000 + canvas);
    let cursor = 10;
    for (let n = packet.readUInt16LE(8); n > 0; n--, cursor += 14) {
      colour(cursor + 8);
      expect(packet[cursor + 12]).toBe(255);
    }
    expect(packet.readUInt16LE(cursor)).toBe(list.quads.length);
    cursor += 2;
    const textures: Buffer[] = [];
    const highlighted = new Set<string>();
    for (const q of paintOrder(list.quads)) {
      const ref = packet.readUInt16LE(cursor + 33);
      cursor += 35;
      if (ref === 1) {
        const size = packet.readUInt16LE(cursor) * packet.readUInt16LE(cursor + 2);
        cursor += 4;
        textures.push(packet.subarray(cursor, cursor + size));
        cursor += size;
      }
      const mask = ref === 1 ? textures.at(-1) : textures[ref - 2];
      const colours = Array.from({ length: packet.readUInt8(cursor++) }, (_, i) =>
        colour(cursor + 4 * i),
      );
      cursor += 4 * colours.length;
      if (!mask) throw Error("Missing face or sprite");
      const source = "texture" in q.paint ? q.paint.texture : undefined;
      const target = q.hit?.target;
      for (const [i, index] of mask.entries()) {
        const u = i % q.width;
        const v = Math.floor(i / q.width);
        if (
          q.light !== undefined &&
          (u === 0 || v === 0 || u === q.width - 1 || v === q.height - 1)
        ) {
          if (source?.indices[i] === 0) expect(index).toBe(0);
          else expect(colours[index - 1]).toBe(0xff000000 + text);
        }
        if (colours[index - 1] !== 0xff000000 + highlight) continue;
        if (q.hit?.meaning === "bell") highlighted.add("bell");
        if (
          target?.kind === "creature" &&
          target.creature === "r2" &&
          source?.roles.includes("asks")
        )
          highlighted.add("ask");
        if (target?.kind !== "workshop") continue;
        for (const area of source?.marks ?? []) {
          if (area.detail !== "lamp" && area.detail !== "window") continue;
          if (u >= area.x && u < area.x + area.width && v >= area.y && v < area.y + area.height)
            highlighted.add(`${target.creature} ${area.detail}`);
        }
      }
    }
    expect(highlighted).toEqual(new Set(["r0 lamp", "r1 window", "bell", "ask"]));
    expect(packet.readUInt16LE(cursor)).toBe(0);
    expect(seen).toEqual(new Set([canvas, text, highlight, gray].map((rgb) => 0xff000000 + rgb)));
  }
});

test("by day the window's ground is the town's own pale ground", () => {
  expect(windowDayGround()).toBe("#e9ebf3");
});

test("a creature past the edge is marked there in its state's tone on a dark plate", () => {
  const [width, height, scale] = [900, 600, 2];
  for (const edge of ["left", "right"] as const) {
    const patches = edgeMarkPatches(
      [{ state: "needs-you", edge, at: 140 }],
      width,
      height,
      scale,
      false,
    );
    const [frame, plate, ...cells] = patches;
    if (!frame || !plate) throw new Error("No mark drawn");
    // The amber frame, the dark plate inside it by one cell, then the glyph and pointer in amber.
    expect(frame.role).toBe("asks");
    expect(plate).toEqual({
      x: frame.x + scale,
      y: frame.y + scale,
      w: frame.w - 2 * scale,
      h: frame.h - 2 * scale,
      role: "asksPlate",
    });
    expect(cells.length).toBeGreaterThan(20);
    expect(cells.every((cell) => cell.role === "asks")).toBe(true);
    // It sits against its own edge, one cell in, centred on the creature's middle.
    if (edge === "left") expect(frame.x).toBe(scale);
    else expect(frame.x + frame.w).toBe(width - scale);
    expect(Math.abs(frame.y + frame.h / 2 - 140 * scale)).toBeLessThanOrEqual(scale);
    for (const cell of cells) {
      expect(cell.x).toBeGreaterThanOrEqual(plate.x);
      expect(cell.x + cell.w).toBeLessThanOrEqual(plate.x + plate.w);
    }
    // The pointer is the column of cells nearest the edge.
    const outer =
      edge === "left" ? Math.min(...cells.map((c) => c.x)) : Math.max(...cells.map((c) => c.x));
    const pointer = cells.filter((cell) => cell.x === outer);
    expect(pointer.length).toBeGreaterThanOrEqual(1);
    expect(pointer.length).toBeLessThanOrEqual(3);
  }
  // Two marks on one edge never overlap, and a stopped one is not amber.
  const two = edgeMarkPatches(
    [
      { state: "stopped", edge: "right", at: 100 },
      { state: "needs-you", edge: "right", at: 102 },
    ],
    width,
    height,
    scale,
    false,
  ).filter((patch) => patch.role !== "asksPlate" && patch.w > scale);
  const [first, second] = two;
  if (!first || !second) throw new Error("Missing marks");
  expect(first.role).toBe("err");
  expect(second.role).toBe("asks");
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.h);
});

test("a town stands whole in its pane at the largest scale it can, down to two pixels a unit", async () => {
  const stage = townFrames(busyCast(), sampleSnapshot(1));
  for (const [width, room] of [
    [2560, 744],
    [1440, 664],
    [1280, 372],
    [2560, 520],
  ] as const) {
    const shot = [width, room, 0, 0, 0, 0, 0, 0, room, width, room, 0, 0, 0, 0, 0, 0];
    const { town, stage: pane } = await stage(shot);
    const at = (eighths: number) => ({ angle: eighths * cornerTurn, eye: raisedEye });
    for (let stop = 0; stop < 8; stop++) {
      const view = townView(town, at(stop), pane);
      const { above, below } = silhouetteOf(town, at(stop));
      // Every roof is in view with the street under it; only the hanging foundation may be short.
      if (view.scale > 2) {
        expect((above + below - 12) * view.scale).toBeLessThanOrEqual(room);
        expect(view.pan).toBeUndefined();
      }
      // One scale larger would not fit, up or across.
      const next = view.scale + 1;
      const whole = townView(town, at(stop), { ...pane, height: 9999, room: 9999 }).scale;
      expect((above + below - 12) * next > room || whole <= view.scale + 1).toBe(true);
      // On the way to the next stop it keeps one scale, the smaller of the two.
      const beside = townView(town, at(stop + 1), pane).scale;
      for (const way of [0.1, 0.5, 0.9])
        expect(townView(town, at(stop + way), pane).scale).toBe(Math.min(view.scale, beside));
    }
  }
});

test("the town gives the market only the room it has to spare", async () => {
  const doings = createDoings();
  doings.market = sampleMarket(Date.now());
  const people = await contactBook(undefined).read();
  const stage = townFrames(people, sampleSnapshot(1), Date.now(), new WeakMap(), doings);
  const side = { angle: 2 * cornerTurn, eye: raisedEye };
  for (const room of [500, 600, 700, 800, 900]) {
    const { town, stage: pane } = await stage([
      ...[1280, room, 0, 0, 0, 0, 0, 0],
      ...[room, 1280, room, 0, 0, 0, 0, 0, 0],
    ]);
    const { seen, scale } = townView(town, side, pane);
    if (!seen) throw new Error("a raised view");
    const own = silhouetteOf(town, side);
    const both = silhouetteOf(town, side, true);
    expect(both.above + both.below).toBeGreaterThan(own.above + own.below);
    // The town is whole; the market is too, once the room holds both.
    expect(seen.above).toBeGreaterThanOrEqual(own.above);
    expect(seen.below).toBeGreaterThanOrEqual(own.below - 12);
    expect(seen.above + seen.below).toBeLessThanOrEqual(room / scale);
    if (both.above + both.below <= room / scale) expect(seen).toEqual(both);
  }
});
