import { describe, expect, it } from "vitest";
import { decoSilverKit } from "./kits/index.ts";
import { backdropOf } from "./sky.ts";

const view = { scale: 2, width: 1008, height: 580, depth: 112, slab: 24 };

describe("the sky", () => {
  it("keeps the moon's crater colours inside the disc and out of the daylight sky", () => {
    const night = backdropOf(decoSilverKit.colours.night, view);
    const day = backdropOf(decoSilverKit.colours.day, view);
    for (const role of ["moonDust", "moonStone"]) {
      const patches = night.filter((rect) => rect.role === role);
      expect(patches.length).toBeGreaterThan(0);
      expect(day.some((rect) => rect.role === role)).toBe(false);
      for (const patch of patches)
        expect(
          night.some(
            (rect) =>
              rect.role === "orb" &&
              rect.alpha === undefined &&
              rect.y === patch.y &&
              rect.x <= patch.x &&
              rect.x + rect.width >= patch.x + patch.width,
          ),
        ).toBe(true);
    }
    const sun = day.filter((rect) => rect.role === "orb");
    expect(sun.some((rect) => rect.dither)).toBe(true);
    expect(new Set(sun.map((rect) => rect.x + rect.width / 2)).size).toBe(1);
  });
});
