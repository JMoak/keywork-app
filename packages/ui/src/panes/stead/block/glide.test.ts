import { describe, expect, it } from "vitest";
import { glideAt, glideMs, glideTimes, nextGlideStep } from "./glide";

describe("the town's turn", () => {
  const rest = { turn: 0, eye: 0 };
  const right = { turn: 1000, eye: 0 };

  it("turns a quarter in seven whole steps over 420 ms, quick at first and settling", () => {
    expect(glideMs(rest, right)).toBe(glideTimes.quarter);
    const times = [0];
    for (let at = nextGlideStep(rest, right, 0); at !== undefined; ) {
      times.push(at);
      at = nextGlideStep(rest, right, at);
    }
    expect(times).toEqual([0, 60, 120, 180, 240, 300, 360]);
    const turns = times.map((at) => glideAt(rest, right, at).turn);
    expect(turns.at(-1)).toBe(1000);
    // Each step moves less than the one before, and none passes the end.
    const moves = turns.map((turn, i) => turn - (turns[i - 1] ?? 0));
    for (let i = 1; i < moves.length; i++) expect(moves[i]).toBeLessThan(moves[i - 1] ?? 0);
    expect(Math.max(...turns)).toBe(1000);
    // Between steps it holds still: whole steps, not a slide.
    expect(glideAt(rest, right, 61)).toEqual(glideAt(rest, right, 119));
    expect(glideAt(rest, right, 5_000)).toEqual(right);
  });

  it("goes the short way round, and a corner's eighth in four steps", () => {
    const back = glideAt({ turn: 3000, eye: 0 }, { turn: 0, eye: 0 }, 0).turn;
    expect(back).toBeGreaterThan(3000);
    const left = glideAt(rest, { turn: 3000, eye: 0 }, 0).turn;
    expect(left).toBeGreaterThan(3000);
    const corner = { turn: 500, eye: 0 };
    expect(glideMs(rest, corner)).toBe(glideTimes.eighth);
    expect(nextGlideStep(rest, corner, 195)).toBeUndefined();
    expect(nextGlideStep(rest, corner, 194)).toBe(195);
  });

  it("lifts the eye in five steps, and a turn mid-glide starts from the step on screen", () => {
    const raised = { turn: 0, eye: 1000 };
    expect(glideAt(rest, raised, 0).eye).toBeGreaterThan(400);
    expect(glideAt(rest, raised, 259).eye).toBe(1000);
    const midway = glideAt(rest, right, 120);
    const onward = glideAt(midway, { turn: 2000, eye: 0 }, 0);
    expect(onward.turn).toBeGreaterThan(midway.turn);
    expect(nextGlideStep(rest, rest, 0)).toBeUndefined();
    expect(glideMs(rest, rest)).toBe(0);
  });
});
