import {
  blockScene,
  eighthTurn,
  firstKit,
  raisedEye,
  restCamera,
} from "@keywork-app/habitat/block";
import { noon, sketchTown } from "@keywork-app/habitat/block/testing";
import { describe, expect, it } from "vitest";
import { createTroupe } from "./troupe.ts";

const eighths = (heading: number | undefined) =>
  heading === undefined ? undefined : ((Math.round(heading / eighthTurn) % 8) + 8) % 8;

describe("the troupe", () => {
  it("never turns a creature back the other way when a picture drawn ahead was asked for first", () => {
    const { world } = blockScene(sketchTown(3), { kit: firstKit, appearance: "night", now: noon });
    const troupe = createTroupe();
    troupe.standing(world, restCamera(0, raisedEye), noon, false);
    // The camera's turn walks the creatures to their new spots. As the reader draws, a picture
    // 200 ms ahead is asked for first, then the moment the window asks for.
    const after = restCamera(1, raisedEye);
    const last = new Map<string, number | undefined>();
    let turning = 0;
    for (let t = 0; t <= 4_000; t += 100) {
      const ahead = troupe.standing(world, after, noon + t + 200, false);
      const now = troupe.standing(world, after, noon + t, false);
      for (const [slug, stand] of ahead) {
        const drawn = eighths(stand.heading);
        if (last.has(slug) && last.get(slug) !== drawn) turning += 1;
        last.set(slug, drawn);
        // The earlier moment shows it as far round as it has been drawn, never turned back.
        expect(eighths(now.get(slug)?.heading), `${slug} at ${t}`).toBe(drawn);
      }
    }
    expect(turning).toBeGreaterThan(3);
  });

  it("keeps a creature on its way when an earlier moment is asked after its walk was drawn ahead", () => {
    const { world } = blockScene(sketchTown(3), { kit: firstKit, appearance: "night", now: noon });
    const inOrder = createTroupe();
    const ahead = createTroupe();
    for (const troupe of [inOrder, ahead])
      troupe.standing(world, restCamera(0, raisedEye), noon, false);
    // The camera's turn walks the creatures to their new spots. The reader draws each request's
    // moment, then two seconds ahead; a wake asks again from a moment in between.
    const after = restCamera(1, raisedEye);
    const place = (stand: { x: number; z: number; stride?: number } | undefined) => [
      stand?.x,
      stand?.z,
      stand?.stride,
    ];
    let walking = 0;
    for (let t = 0; t <= 6_000; t += 150) {
      ahead.standing(world, after, noon + t, false);
      for (let k = 50; k <= 2_000; k += 50) ahead.standing(world, after, noon + t + k, false);
      const wake = noon + t + 100;
      const wanted = inOrder.standing(world, after, noon + t, false);
      const asked = inOrder.standing(world, after, wake, false);
      const again = ahead.standing(world, after, wake, false);
      for (const [slug, stand] of asked) {
        if (stand.stride !== undefined) walking += 1;
        expect(place(again.get(slug)), `${slug} at ${t}`).toEqual(place(stand));
      }
      expect(wanted.size).toBe(asked.size);
    }
    expect(walking).toBeGreaterThan(3);
  });
});
