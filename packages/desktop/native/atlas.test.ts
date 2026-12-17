import { expect, test } from "bun:test";
import { atlas } from "./atlas.ts";

test("all nine native loops use tight, stable bounds and little-endian frame timings", () => {
  const bytes = Buffer.from(atlas());
  let offset = 0;
  const silhouettes = new Set<string>();
  for (let slot = 0; slot < 9; slot++) {
    const width = bytes.readUInt8(offset++);
    const height = bytes.readUInt8(offset++);
    const frames = bytes.readUInt8(offset++);
    const poses = new Set<string>();
    const xs = new Set<number>();
    const ys = new Set<number>();
    for (let frame = 0; frame < frames; frame++) {
      const ms = bytes.readUInt16LE(offset);
      expect(ms).toBeGreaterThanOrEqual(60);
      expect(ms).toBeLessThanOrEqual(5000);
      offset += 2;
      const pixels = bytes.subarray(offset, offset + width * height * 4);
      offset += pixels.length;
      const mask = pixels.filter((_, index) => index % 4 === 3);
      expect(mask.every((alpha) => alpha === 0 || alpha === 255)).toBe(true);
      expect(mask.includes(255)).toBe(true);
      if (frame === 0) silhouettes.add(Buffer.from(mask).toString("base64"));
      poses.add(pixels.toString("base64"));
      mask.forEach((alpha, i) => {
        if (!alpha) return;
        xs.add(i % width);
        ys.add(Math.floor(i / width));
      });
    }
    expect(poses.size).toBeGreaterThan(1);
    expect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]).toEqual([
      0,
      0,
      width - 1,
      height - 1,
    ]);
  }
  expect(silhouettes.size).toBe(9);
  expect(offset).toBe(bytes.length);
});
