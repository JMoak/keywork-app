import { expect, test } from "bun:test";
import { drawList, paintOrder } from "../../habitat/src/block/index.ts";
import { paintTown, townFrames } from "./blocks.ts";
import { sampleSnapshot } from "./sample.ts";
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
          source?.roles[0] === "accent"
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
