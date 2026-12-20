import type { SessionSummary } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import { arcHueRank, creatureInTitle, titleBot } from "./identity.ts";

const session = (extra: Partial<SessionSummary>): SessionSummary => ({
  id: "s1",
  title: "t",
  createdAt: "2026-10-07T00:00:00.000Z",
  lastActivityAt: "2026-10-07T00:00:00.000Z",
  messageCount: 1,
  ...extra,
});

const bots = [{ name: "reviewer", sigil: "◆" }];

describe("identity in the title row", () => {
  it("spells a bound bot as sigil and name, typographic and never a hue", () => {
    expect(titleBot(session({ bot: "reviewer" }), bots)).toEqual({ sigil: "◆", name: "reviewer" });
  });

  it("shows the written creature name once beside a Stead conversation title", () => {
    const bot = { sigil: "W", name: "wren-2" };
    const nameOf = () => "Little Wren";
    expect(creatureInTitle(bot, "Seat rules", nameOf)).toEqual({ name: "Little Wren" });
    expect(creatureInTitle(bot, "Little Wren", nameOf)).toBeUndefined();
  });

  it("takes the arc hue from the arc's ordinal and leaves spawn rank to decide otherwise", () => {
    const ordinals = { "arc-0": 0, pricing: 2 };
    expect(arcHueRank(session({ arc: "pricing" }), ordinals)).toBe(2);
    expect(arcHueRank(session({ arc: "vanished" }), ordinals)).toBeUndefined();
    expect(arcHueRank(session({}), ordinals)).toBeUndefined();
  });
});
