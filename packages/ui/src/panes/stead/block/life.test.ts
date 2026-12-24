import { creatureReading } from "@keywork-app/habitat";
import {
  aspectSeen,
  type BlockWorld,
  blockScene,
  type FacedStand,
  firstKit,
  squareOn,
  tickMs,
} from "@keywork-app/habitat/block";
import { noon, sketchTown, slugOf } from "@keywork-app/habitat/block/testing";
import { describe, expect, it } from "vitest";
import { figureMoveAt, heardAt } from "../../../small-stead/figure-moves.ts";
import {
  breatheCycleMs,
  createLife,
  doingWords,
  hammerCycleMs,
  idleTicks,
  type LifeInputs,
  loopOffset,
  restAt,
  restBeat,
  restFrameAt,
  restWindowMs,
  ringMs,
  seedOf,
  toolCue,
} from "./life.ts";

const slug = slugOf(0);

function townDoing(state: "idle" | "porch" | "working"): BlockWorld {
  const town = sketchTown(1);
  const reading = creatureReading(town, slug, noon);
  const { world } = blockScene(
    { ...town, mills: {}, ...(state === "idle" ? { threads: {} } : {}) },
    {
      kit: firstKit,
      appearance: "day",
      now: noon,
      readings: {
        [slug]: { ...reading, state, carrier: state === "idle" ? undefined : reading.carrier },
      },
      porch: { quiet: false, note: false },
      lastActivity: { [slug]: noon },
    },
  );
  return world;
}

function standAt(world: BlockWorld, heading: number): Map<string, FacedStand> {
  const member = world.cast[0];
  if (!member) throw new Error("Missing resident");
  return new Map([[member.slug, { x: 0, z: 0, heading }]]);
}

const inputs: LifeInputs = {
  toward: 0,
  eye: squareOn,
  seeds: new Map([[slug, 7]]),
  reduced: false,
};

describe("rest", () => {
  it("blinks on each creature's own seeded rhythm and never in step with a neighbour", () => {
    const beats = [0, 1, 2].map((order) =>
      Array.from({ length: 40 }, (_, k) => restBeat([7, 3, 0][order] ?? 0, order, k)),
    );
    for (const own of beats) {
      for (const [k, beat] of own.entries()) {
        // One beat in each 4.8 s window, a quarter to three quarters of a second long.
        expect(beat.until - beat.from).toBeGreaterThanOrEqual(250);
        expect(beat.until - beat.from).toBeLessThanOrEqual(750);
        const next = own[k + 1];
        if (next) {
          expect(next.from - beat.from).toBeGreaterThan(restWindowMs - 800);
          expect(next.from - beat.from).toBeLessThan(restWindowMs + 800);
        }
      }
      // Mostly blinks; now and then a stretch or a look round, never every time.
      const accents = own.filter((beat) => beat.kind !== "blink").length;
      expect(accents).toBeGreaterThan(0);
      expect(accents).toBeLessThan(own.length / 2);
    }
    // Neighbours rest in their own thirds of the window: no two beats ever overlap.
    const all = beats.flat().sort((a, b) => a.from - b.from);
    for (const [i, beat] of all.entries()) {
      const next = all[i + 1];
      if (next) expect(next.from).toBeGreaterThanOrEqual(beat.until);
    }
  });

  it("shows the frame of the beat at a given moment and says when it changes next", () => {
    const beat = restBeat(7, 0, 5);
    const frame = beat.kind === "blink" ? 1 : beat.kind === "stretch" ? 2 : 3;
    expect(restFrameAt(7, 0, beat.from - 1)).toBe(0);
    expect(restFrameAt(7, 0, beat.from)).toBe(frame);
    expect(restFrameAt(7, 0, beat.until - 1)).toBe(frame);
    expect(restFrameAt(7, 0, beat.until)).toBe(0);
    expect(restAt(7, 0, beat.from - 1).next).toBe(beat.from);
    expect(restAt(7, 0, beat.from).next).toBe(beat.until);
    // A creature facing away only looks round; its blinks cannot be seen and wake nothing.
    const away = restAt(7, 0, beat.from - 1, true);
    if (beat.kind === "blink") expect(away.next).toBeGreaterThan(beat.until);
    else expect(away.next).toBe(beat.from);
  });

  it("holds the rest clip's frame as a cue, not a running clip, so the town stays still", () => {
    const world = townDoing("idle");
    const standing = standAt(world, Math.PI / 4);
    const life = createLife();
    const beat = restBeat(7, 0, 3);
    for (const t of [beat.from - 1, beat.from, beat.until]) {
      const lived = life.at(world, standing, t, inputs);
      const cue = lived.world.cast[0]?.cue;
      expect(cue?.pose).toBe("idle");
      expect(cue?.index).toBe(idleTicks[restFrameAt(7, 0, t)]);
      expect(lived.next).toBe(restAt(7, 0, t).next);
    }
    // Reduced motion: nothing cued, nothing due.
    const still = life.at(world, standing, beat.from, { ...inputs, reduced: true });
    expect(still.world).toBe(world);
    expect(still.next).toBeUndefined();
  });
});

describe("listening and the nod", () => {
  it("turns from its rest pose to face the way it stands while the keeper writes, then back", () => {
    const world = townDoing("idle");
    const heading = 0;
    const standing = standAt(world, heading);
    const aspect = aspectSeen(heading, squareOn);
    expect(aspect).toBe(0);
    const life = createLife();
    const since = noon + 1000;
    const listening = { slug, since };
    // Before: resting in its pose.
    expect(
      life.at(world, standing, since - 1, { ...inputs, listening }).world.cast[0]?.cue?.pose,
    ).toBe("idle");
    // The first 70 ms: the turnaround's three-quarter eighth, the way the pose faces.
    const first = life.at(world, standing, since, { ...inputs, listening });
    expect(first.world.cast[0]?.cue).toBeUndefined();
    expect(aspectSeen(first.standing.get(slug)?.heading ?? 0, squareOn)).toBe(7);
    expect(first.next).toBe(since + 70);
    // Then its own view, held for as long as the draft is there.
    const facing = life.at(world, standing, since + 70, { ...inputs, listening });
    expect(aspectSeen(facing.standing.get(slug)?.heading ?? 0, squareOn)).toBe(0);
    expect(facing.next).toBeUndefined();
    // The draft is gone: an eighth back, then the rest pose again.
    const until = since + 5000;
    const back = life.at(world, standing, until, { ...inputs, listening: { ...listening, until } });
    expect(aspectSeen(back.standing.get(slug)?.heading ?? 0, squareOn)).toBe(7);
    expect(back.next).toBe(until + 70);
    const rested = life.at(world, standing, until + 70, {
      ...inputs,
      listening: { ...listening, until },
    });
    expect(rested.world.cast[0]?.cue?.pose).toBe("idle");
  });

  it("nods once as a sent message lands, the product's own nod", () => {
    const world = townDoing("idle");
    const standing = standAt(world, 0);
    const life = createLife();
    const at = noon + 2000;
    const heard = [{ slug, at }];
    expect(life.at(world, standing, at - 1, { ...inputs, heard }).next).toBeLessThanOrEqual(at);
    for (const t of [at + 50, at + 120, at + 400, at + 1100]) {
      const lived = life.at(world, standing, t, { ...inputs, heard });
      expect(lived.offsets.get(slug)).toEqual(heardAt(t - at));
    }
  });
});

describe("work, asking and replies", () => {
  it("times the hammer as blows: raised, struck a pixel lower, held, three times, then a rest", () => {
    expect(toolCue("bash", 0, false)).toEqual({ pose: "hammer", index: 0, dip: false, next: 375 });
    expect(toolCue("bash", 375, false)).toEqual({ pose: "hammer", index: 2, dip: true, next: 500 });
    expect(toolCue("bash", 500, false)).toEqual({
      pose: "hammer",
      index: 2,
      dip: false,
      next: 750,
    });
    expect(toolCue("bash", 750, false).index).toBe(0);
    expect(toolCue("bash", 2250, false)).toEqual({
      pose: "work",
      index: 0,
      dip: false,
      next: hammerCycleMs,
    });
    expect(toolCue("bash", hammerCycleMs, false).pose).toBe("hammer");
    // Reading at the sheet's beat, half again as slow while another creature needs the keeper.
    expect(toolCue("read", 0, false).pose).toBe("read");
    expect(toolCue("edit", 3 * tickMs, false)).toMatchObject({ pose: "carve", index: 3 });
    expect(toolCue("edit", 3 * tickMs, true).index).toBe(2);
    expect(doingWords("read", "invitation.md")).toBe("reading invitation.md");
    expect(doingWords("bash", "bun  test")).toBe("running bun test");
    expect(doingWords("todo", "")).toBe("using todo");
  });

  it("plays the tool at hand at its bench, from its own point in the loop", () => {
    const world = townDoing("working");
    const standing = standAt(world, 0);
    const life = createLife();
    // Its clip starts `offset` into the hammer's cycle: taken up this long ago, it strikes now.
    const offset = loopOffset(7, hammerCycleMs);
    const since = noon - 375 - (hammerCycleMs - offset);
    const lived = life.at(world, standing, noon, {
      ...inputs,
      tools: new Map([[slug, { name: "bash", since }]]),
    });
    expect(lived.world.cast[0]?.cue).toMatchObject({ pose: "hammer", index: 2 });
    expect(lived.offsets.get(slug)).toEqual({ x: 0, y: 0.5 });
    expect(lived.next).toBe(noon + 125);
  });

  it("starts each creature's loops at a point seeded from its own id, so none move in step", () => {
    const ids = ["a".repeat(64), "b".repeat(64), "c".repeat(64)];
    const seeds = ids.map(seedOf);
    expect(new Set(seeds).size).toBe(3);
    expect(seedOf(ids[0] ?? "")).toBe(seeds[0]);
    // Offsets fall on whole art ticks within one cycle.
    for (const seed of seeds) {
      const offset = loopOffset(seed, hammerCycleMs);
      expect(offset % tickMs).toBe(0);
      expect(offset).toBeGreaterThanOrEqual(0);
      expect(offset).toBeLessThan(hammerCycleMs);
    }
    // Two creatures taking up the hammer in the same instant: over its cycle they show different
    // frames most of the time.
    const world = townDoing("working");
    const standing = standAt(world, 0);
    const since = noon;
    const [first, second] = [0, 1].map((i) => {
      const life = createLife();
      return Array.from({ length: hammerCycleMs / tickMs }, (_, k) => {
        const lived = life.at(world, standing, since + k * tickMs, {
          ...inputs,
          seeds: new Map([[slug, seeds[i] ?? 0]]),
          tools: new Map([[slug, { name: "bash", since }]]),
        });
        const cue = lived.world.cast[0]?.cue;
        return `${cue?.pose}:${cue?.index}:${lived.offsets.get(slug)?.y ?? 0}`;
      });
    });
    const apart = (first ?? []).filter((frame, k) => frame !== second?.[k]).length;
    expect(loopOffset(seeds[0] ?? 0, hammerCycleMs)).not.toBe(
      loopOffset(seeds[1] ?? 0, hammerCycleMs),
    );
    expect(apart).toBeGreaterThan(0);
  });

  it("rings once on reaching the porch, faces the keeper an eighth at a time, then waits breathing", () => {
    const world = townDoing("porch");
    const member = world.cast[0];
    if (!member || member.stands === member.home)
      throw new Error("Expected the asker at the porch");
    const standing = standAt(world, Math.PI);
    const life = createLife();
    const arrived = noon + 500;
    const first = life.at(world, standing, arrived, inputs);
    expect(first.world.cast[0]?.cue).toMatchObject({ pose: "ring", index: 0 });
    expect(Math.abs(Math.PI - (first.standing.get(slug)?.heading ?? 0))).toBeCloseTo(Math.PI / 4);
    expect(first.next).toBe(arrived + 70);
    const turned = life.at(world, standing, arrived + 300, inputs);
    expect(turned.standing.get(slug)?.heading).toBeCloseTo(0);
    const waiting = life.at(world, standing, arrived + ringMs + 300, inputs);
    expect(waiting.world.cast[0]?.cue).toMatchObject({ pose: "wait", index: 0 });
    // Its breath starts at its own point after the ring.
    expect(waiting.offsets.get(slug)).toEqual(
      figureMoveAt("breathe", 300 - loopOffset(7, breatheCycleMs)),
    );
  });

  it("turns to the keeper and waves once as its reply lands", () => {
    const world = townDoing("idle");
    const standing = standAt(world, Math.PI / 2);
    const life = createLife();
    const reply = noon;
    const replies = new Map([[slug, reply]]);
    expect(
      life.at(world, standing, reply + 100, { ...inputs, replies }).world.cast[0]?.cue,
    ).toMatchObject({ pose: "idle", index: 0 });
    expect(
      life.at(world, standing, reply + 800, { ...inputs, replies }).world.cast[0]?.cue,
    ).toMatchObject({ pose: "greet", index: 0 });
    expect(
      life.at(world, standing, reply + 900, { ...inputs, replies }).world.cast[0]?.cue,
    ).toMatchObject({ pose: "greet", index: 2 });
    expect(
      life.at(world, standing, reply + 1600, { ...inputs, replies }).world.cast[0]?.cue,
    ).toMatchObject({ pose: "idle" });
  });
});
