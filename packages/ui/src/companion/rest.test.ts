import { describe, expect, it } from "vitest";
import type { TeamMember, TeamSnapshot } from "./port.ts";
import { shownAtRest } from "./rest.ts";

const member = (slug: string, first = false): TeamMember => ({
  slug,
  name: slug,
  skin: undefined,
  identity: 0,
  order: 0,
  doing: first ? "porch" : "idle",
  telling: first ? "needs you" : "resting",
  threadId: undefined,
  first,
});

const team = (...members: TeamMember[]): TeamSnapshot => ({ kit: "kit", pitch: 30, members });

describe("what stands beside the companion's creature", () => {
  it("is nothing at rest where the feed drives the bubble, and the whole team once he asks", () => {
    const calm = { fed: true, team: team(member("wren"), member("moss")), current: "wren" };
    expect(shownAtRest({ ...calm, askedFor: false })).toEqual({
      team: undefined,
      egg: false,
      badge: false,
    });
    expect(shownAtRest({ ...calm, askedFor: true })).toEqual({
      team: calm.team,
      egg: true,
      badge: false,
    });
  });

  it("is only another creature that needs him, never the one already showing", () => {
    const moss = member("moss", true);
    const others = { fed: true, askedFor: false, current: "wren" };
    expect(
      shownAtRest({ ...others, team: team(member("wren"), moss, member("pip")) }).team,
    ).toEqual(team(moss));
    expect(shownAtRest({ ...others, current: "moss", team: team(member("wren"), moss) }).team).toBe(
      undefined,
    );
  });

  it("stands as it always has without the feed", () => {
    const whole = team(member("wren"), member("moss"));
    expect(shownAtRest({ fed: false, askedFor: false, team: whole, current: "wren" })).toEqual({
      team: whole,
      egg: true,
      badge: true,
    });
  });
});
