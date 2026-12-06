import { describe, expect, it } from "vitest";
import {
  dimmedAt,
  type PanelAttention,
  type StandingFacts,
  smallSteadStands,
} from "./attention.ts";

describe("when the small stead stands", () => {
  const behind: StandingFacts = {
    showing: "when-behind",
    switchedOn: true,
    worksBehind: true,
    stands: "behind",
    companionInItsPlace: false,
  };

  it("stands where the stead went while the stead is behind, and steps away when it comes in front", () => {
    expect(smallSteadStands(behind)).toBe(true);
    expect(smallSteadStands({ ...behind, stands: "in-front" })).toBe(false);
  });

  it("stays away when he switched it off, turned it into the companion, or the app never works behind", () => {
    expect(smallSteadStands({ ...behind, switchedOn: false })).toBe(false);
    expect(smallSteadStands({ ...behind, companionInItsPlace: true })).toBe(false);
    expect(smallSteadStands({ ...behind, worksBehind: false })).toBe(false);
    expect(smallSteadStands({ ...behind, showing: "never" })).toBe(false);
  });

  it("is one of two sizes with the companion: turned out of it, it stands at once, and the companion floating holds its place", () => {
    const inFront = { ...behind, stands: "in-front" as const };
    expect(smallSteadStands({ ...inFront, turnedInto: true })).toBe(true);
    expect(smallSteadStands({ ...inFront, turnedInto: true, companionInItsPlace: true })).toBe(
      false,
    );
    expect(smallSteadStands({ ...behind, turnedInto: false, companionInItsPlace: true })).toBe(
      false,
    );
  });
});

describe("when the small stead is washed back", () => {
  const resting: PanelAttention = {
    pointerOver: false,
    holdsKeyboard: false,
    needsHim: false,
    litUntil: 1_000,
  };

  it("is washed back once a change has had its three seconds", () => {
    expect(dimmedAt(999, resting)).toBe(false);
    expect(dimmedAt(1_000, resting)).toBe(true);
  });

  it("comes up under his pointer or with his keyboard, and stays up while something needs him", () => {
    expect(dimmedAt(5_000, { ...resting, pointerOver: true })).toBe(false);
    expect(dimmedAt(5_000, { ...resting, holdsKeyboard: true })).toBe(false);
    expect(dimmedAt(5_000, { ...resting, needsHim: true })).toBe(false);
  });
});
