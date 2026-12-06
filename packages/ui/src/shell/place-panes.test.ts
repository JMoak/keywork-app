import type { SteadPlace } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import type { PaneId } from "../layout/index.ts";
import type { PaneSpec } from "../panes/index.ts";
import type { OutsidePanes } from "./outside-panes.ts";
import { createPlacePanes } from "./place-panes.ts";
import type { Tiler } from "./tiler.ts";

const barn: SteadPlace = { kind: "project", creature: "wren", directory: "C:/work/barn" };
const folder: PaneSpec = { kind: "file", path: "barn" };
const talk: PaneSpec = { kind: "conversation", sessionId: "talk" };
const changes: PaneSpec = { kind: "diff", sessionId: "talk" };

function aPlaceOnTheGround() {
  const panes = new Map<PaneId, PaneSpec>();
  const sets: (readonly PaneSpec[])[] = [];
  const alone: PaneSpec[] = [];
  const inside: PaneSpec[] = [];
  const raised: PaneId[] = [];
  const open = (spec: PaneSpec): PaneId => {
    const pane = `pane-${panes.size + 1}`;
    panes.set(pane, spec);
    return pane;
  };
  const tiler = {
    findPane: (wanted: (spec: PaneSpec) => boolean) =>
      [...panes].find(([, spec]) => wanted(spec))?.[0],
    panes: () => [...panes.keys()],
    spec: (pane: PaneId) => panes.get(pane),
    isOutside: (pane: PaneId) => panes.get(pane)?.kind !== "conversation",
    focus: () => ({ ok: true }),
  } as unknown as Tiler;
  const outside = {
    reachesOutside: true,
    standOutside: async (spec: PaneSpec) => {
      alone.push(spec);
      return open(spec);
    },
    raise: (pane: PaneId) => void raised.push(pane),
  } as unknown as OutsidePanes;
  const placePanes = createPlacePanes({
    tiler,
    outside,
    onPage: () => undefined,
    settingPlaceOf: () => undefined,
    slotOf: () => undefined,
    openInside: (spec) => {
      inside.push(spec);
      open(spec);
    },
    keptInside: (spec) => spec.kind === "conversation",
    motion: () => ({ reducedMotion: true, tier: "interact" }),
    act: () => undefined,
    setOutSet: async (things) => {
      sets.push(things);
      return things.map(open);
    },
  });
  return { placePanes, sets, alone, inside, raised };
}

describe("a press on a place while the town is the ground", () => {
  it("sets out what goes outside as one set, as a press on a feed item does, and a second press brings it forward", async () => {
    const ground = aPlaceOnTheGround();
    ground.placePanes.setOutTogether([folder, talk, changes], barn);
    await Promise.resolve();
    expect(ground.sets).toEqual([[folder, changes]]);
    expect(ground.alone).toEqual([]);
    expect(ground.inside).toEqual([talk]);
    expect(ground.placePanes.bringForward(barn)).toBe(true);
    expect(ground.raised).toHaveLength(2);
  });
});
