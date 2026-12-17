import { expect, test } from "bun:test";
import { kits } from "../../habitat/src/block/index.ts";
import { townStage } from "./blocks.ts";
import { session } from "./bridge.ts";
import { sampleSnapshot } from "./sample.ts";
import { contactBook } from "./town.ts";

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

test("the opening town stays inside the pane with three complete pixel-grid silhouettes", async () => {
  const stage = townStage(await contactBook(undefined).read(), sampleSnapshot(1));
  for (const [width, dpr] of [
    [644, 1],
    [628, 1],
    [500, 1],
    [1288, 2],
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
        expect([a, packet.readFloatLE(at + 12)]).toEqual([2 * dpr, 2 * dpr]);
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        bodies.add(hit);
      }
      at += 35;
      if (texture === 1) at += 4 + packet.readUInt16LE(at) * packet.readUInt16LE(at + 2);
      at += 1 + 4 * packet.readUInt8(at);
    }
    expect(bodies).toEqual(new Set([101, 102, 103]));
    expect(left).toBeGreaterThan(0);
    expect(right).toBeLessThan(width);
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
