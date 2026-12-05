import { describe, expect, it } from "vitest";
import { createRestraint, restraintMetrics } from "./restraint.ts";

const { liveliestEveryMs } = restraintMetrics;

describe("the liveliest effects, at most once in ten seconds for a creature", () => {
  it("plays game once, then the same act one level down until ten seconds have passed", () => {
    const restraint = createRestraint();
    expect(liveliestEveryMs).toBe(10_000);
    expect(restraint.levelAllowed("vey", "game", 1_000)).toBe("game");
    restraint.playedItsLiveliest("vey", 1_000);
    expect(restraint.levelAllowed("vey", "game", 1_001)).toBe("lively");
    expect(restraint.levelAllowed("vey", "game", 1_000 + liveliestEveryMs - 1)).toBe("lively");
    expect(restraint.levelAllowed("vey", "game", 1_000 + liveliestEveryMs)).toBe("game");
  });

  it("counts from the last time it really played, not from when it was last asked", () => {
    const restraint = createRestraint();
    restraint.playedItsLiveliest("vey", 0);
    expect(restraint.levelAllowed("vey", "game", 9_000)).toBe("lively");
    expect(restraint.levelAllowed("vey", "game", 10_000)).toBe("game");
    restraint.playedItsLiveliest("vey", 10_000);
    expect(restraint.levelAllowed("vey", "game", 19_999)).toBe("lively");
  });

  it("holds each creature to its own ten seconds, and never lowers a level that is not the liveliest", () => {
    const restraint = createRestraint();
    restraint.playedItsLiveliest("vey", 0);
    expect(restraint.levelAllowed("moss", "game", 1)).toBe("game");
    expect(restraint.levelAllowed("vey", "lively", 1)).toBe("lively");
    expect(restraint.levelAllowed("vey", "composed", 1)).toBe("composed");
  });
});
