import { moods } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import {
  type Arrival,
  arrivalFor,
  type Happening,
  type Level,
  levels,
  type Means,
  manners,
  moveFor,
  type Origin,
  patternFor,
  type Said,
} from "./manner.ts";
import { plainSignature, signatureOf } from "./signature.ts";

type Mood = (typeof moods)[number];

function means(mood: Mood, over: Partial<Means> = {}): Means {
  return { scaled: true, level: manners[mood].level, signature: plainSignature, ...over };
}

function arrives(origin: Origin, mood: Mood, over: Partial<Means> = {}): Arrival {
  return arrivalFor(origin, mood, means(mood, over));
}

describe("how one window arrives, by where it comes from and then by its mood", () => {
  it("glides out of the console whatever the mood, since it really was open there", () => {
    for (const mood of moods) {
      expect(arrives("console", mood)).toMatchObject({ style: "glide", from: "console" });
    }
  });

  it("unfolds from the pane it grew from, the two leaning toward each other", () => {
    expect(arrives("pane", "calm")).toEqual({
      style: "unfold",
      from: "pane",
      bounce: 0,
      leans: true,
    });
    expect(arrives("pane", "playful")).toMatchObject({ style: "unfold", bounce: 0.3, leans: true });
  });

  it("rises from its building when that is on screen, before any mood is asked", () => {
    expect(arrives("building", "calm")).toMatchObject({ style: "unfold", from: "building" });
    expect(arrives("building", "brisk")).toEqual({
      style: "unfold",
      from: "building",
      bounce: 0.1,
      leans: false,
    });
  });

  it("fades and lifts when it comes from nowhere and the mood is calm or tentative", () => {
    for (const mood of ["calm", "tentative"] as const) {
      expect(arrives("nowhere", mood)).toEqual({
        style: "lift",
        from: "seat",
        bounce: 0,
        leans: false,
      });
    }
  });

  it("pops when brisk, decisive or urgent, and urgent pops with no overshoot", () => {
    expect(arrives("nowhere", "brisk")).toMatchObject({ style: "pop", from: "seat", bounce: 0.15 });
    expect(arrives("nowhere", "decisive")).toMatchObject({ style: "pop", bounce: 0.15 });
    expect(arrives("nowhere", "urgent")).toMatchObject({ style: "pop", bounce: 0 });
  });

  it("unfolds from the creature when eager or playful, and playful bounces", () => {
    expect(arrives("nowhere", "eager")).toMatchObject({
      style: "unfold",
      from: "creature",
      bounce: 0.15,
    });
    expect(arrives("nowhere", "playful")).toMatchObject({
      style: "unfold",
      from: "creature",
      bounce: 0.3,
    });
  });

  it("falls back to a fade and lift from the origin's direction when no scaled picture can be drawn", () => {
    const inPlace = { scaled: false };
    expect(arrives("building", "brisk", inPlace)).toMatchObject({
      style: "lift",
      from: "building",
    });
    expect(arrives("pane", "eager", inPlace)).toMatchObject({
      style: "lift",
      from: "pane",
      leans: true,
    });
    expect(arrives("nowhere", "playful", inPlace)).toMatchObject({
      style: "lift",
      from: "creature",
    });
  });

  it("unfolds from the thing the keeper pressed whatever the mood, in the mood's own bounce", () => {
    for (const mood of moods) {
      expect(arrives("pressed", mood)).toMatchObject({ style: "unfold", from: "pressed" });
    }
    expect(arrives("pressed", "calm")).toEqual({
      style: "unfold",
      from: "pressed",
      bounce: 0,
      leans: false,
    });
    expect(arrives("pressed", "playful")).toMatchObject({ bounce: 0.3 });
    expect(arrives("pressed", "brisk", { scaled: false })).toMatchObject({
      style: "lift",
      from: "pressed",
    });
  });

  it("falls back from a pop to a fade and lift in place, and leaves a glide as it is", () => {
    const inPlace = { scaled: false };
    expect(arrives("nowhere", "brisk", inPlace)).toMatchObject({ style: "lift", from: "seat" });
    expect(arrives("console", "brisk", inPlace)).toMatchObject({ style: "glide", from: "console" });
  });

  it("lets a playful creature reach first for the arrival its signature names, the same every time", () => {
    const reaching = (reach: number): Arrival =>
      arrives("nowhere", "playful", { signature: { ...plainSignature, reach } });
    expect(reaching(0).style).toBe("unfold");
    expect(reaching(1).style).toBe("pop");
    expect(reaching(2).style).toBe("unfold");
    expect(signatureOf("vey")).toEqual(signatureOf("vey"));
    expect(arrives("nowhere", "brisk", { signature: { ...plainSignature, reach: 1 } }).style).toBe(
      "pop",
    );
  });
});

describe("how several arrive or re-arrange, by how the creature said they relate", () => {
  const cases: readonly (readonly [Said, string])[] = [
    [{ relation: "tasks", led: false }, "by-task"],
    [{ relation: "tasks", shape: "board", led: true }, "by-task"],
    [{ relation: "sequence", led: false }, "in-line"],
    [{ relation: "alternatives", led: false }, "together"],
    [{ shape: "lead-and-cards", led: false }, "ripple"],
    [{ shape: "lead-and-stack", led: false }, "ripple"],
    [{ shape: "split", led: false }, "ripple"],
    [{ shape: "grid", led: true }, "ripple"],
    [{ relation: "notes", led: true }, "ripple"],
    [{ shape: "grid", led: false }, "sweep"],
    [{ shape: "board", led: false }, "sweep"],
    [{ relation: "notes", led: false }, "sweep"],
    [{ led: false }, "sweep"],
  ];

  it("reads the relation first, then a lead, then the shape", () => {
    for (const [said, pattern] of cases) expect([said, patternFor(said)]).toEqual([said, pattern]);
  });
});

describe("the small move an event calls for", () => {
  const cases: readonly (readonly [Happening, string | undefined])[] = [
    [{ what: "marked", tone: "good" }, "nod"],
    [{ what: "marked", tone: "bad" }, "shake"],
    [{ what: "marked", tone: "caution" }, undefined],
    [{ what: "marked", tone: undefined }, undefined],
    [{ what: "signalled", signal: "critical" }, "shake"],
    [{ what: "signalled", signal: "needs-you" }, "breathe"],
    [{ what: "pointed-at" }, "nudge"],
    [{ what: "arrived-beside-what-it-grew-from" }, "lean"],
    [{ what: "joined-a-set", mood: "eager", alone: true }, "hop"],
    [{ what: "joined-a-set", mood: "playful", alone: true }, "hop"],
    [{ what: "joined-a-set", mood: "playful", alone: false }, undefined],
    [{ what: "joined-a-set", mood: "brisk", alone: true }, undefined],
    [{ what: "set-arranged", mood: "decisive" }, "settle"],
    [{ what: "set-arranged", mood: "brisk" }, undefined],
    [{ what: "delivery-landed" }, "settle"],
  ];

  it("is the one the table names, and none where the table names none", () => {
    for (const [happening, move] of cases) {
      expect([happening, moveFor(happening)]).toEqual([happening, move]);
    }
  });
});

describe("the level of game", () => {
  it("follows the mood, one line a mood", () => {
    const levelOf = Object.fromEntries(moods.map((mood) => [mood, manners[mood].level]));
    expect(levelOf).toEqual({
      calm: "composed",
      brisk: "lively",
      eager: "lively",
      playful: "game",
      urgent: "composed",
      decisive: "lively",
      tentative: "composed",
    } satisfies Record<Mood, Level>);
  });

  it("caps the overshoot: none when composed, a little when lively, the most in game", () => {
    expect(arrives("nowhere", "playful", { level: "lively" }).bounce).toBe(levels.lively.bounce);
    expect(arrives("nowhere", "playful", { level: "composed" }).bounce).toBe(0);
    expect(arrives("pane", "playful", { level: "game" }).bounce).toBe(levels.game.bounce);
  });
});
