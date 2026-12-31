import { describe, expect, it } from "vitest";
import { clockCells, probeClock } from "./clock.ts";

describe("the loopback clock", () => {
  const clock = probeClock();

  it("distinguishes a two-cell carry error from a real 512 ms delay", () => {
    const displayed = 0x8000_1c20;
    const earlier = clock.stamp(displayed - 512);
    const current = clock.stamp(displayed);
    const wrong = [...earlier.slice(0, 34), ...current.slice(34)];
    expect(earlier[34]).toBe(current[34]);
    expect(clock.read(wrong)).toBeUndefined();
    expect(clock.read(earlier)?.(displayed)).toBe(512);
  });

  it("keeps fractional frame ages across the unsigned 32-bit rollover", () => {
    const wrap = 2 ** 32;
    expect(clock.read(clock.stamp(wrap - 1))?.(wrap + 32.5)).toBe(33.5);
    expect(clock.read(clock.stamp(wrap))?.(wrap + 4999)).toBe(4999);
  });

  it("rejects every single and paired cell flip, including damage to the checks", () => {
    const stamp = clock.stamp(0xa5a5_5a5a);
    for (let first = 0; first < clockCells; first++) {
      for (let second = first; second < clockCells; second++) {
        const damaged = stamp.map((bit, i) => (i === first || i === second ? 1 - bit : bit));
        expect(clock.read(damaged), `cells ${first}, ${second}`).toBeUndefined();
      }
    }
  });
});
