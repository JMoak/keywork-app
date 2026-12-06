import { describe, expect, it } from "vitest";
import type { PaneId } from "../layout/index.ts";
import type { PaneSpec } from "../panes/index.ts";
import type { Sending } from "../surfaces/outside/panes-outside.tsx";
import type { OutsidePanes } from "./outside-panes.ts";
import { createPressedSets } from "./pressed-sets.ts";
import type { Tiler } from "./tiler.ts";

function aDeskOfPanes() {
  const panes = new Map<PaneId, PaneSpec>();
  const asked: { spec: PaneSpec; focus: boolean }[] = [];
  const tiler = {
    findPane: (wanted: (spec: PaneSpec) => boolean) =>
      [...panes].find(([, spec]) => wanted(spec))?.[0],
    isOutside: () => true,
  } as unknown as Tiler;
  const outside = {
    reachesOutside: true,
    standOutside: async (spec: PaneSpec, sending: Sending) => {
      asked.push({ spec, focus: sending.focus });
      const pane = `pane-${panes.size + 1}`;
      panes.set(pane, spec);
      return pane;
    },
    arrange: async () => undefined,
  } as unknown as OutsidePanes;
  const sets = createPressedSets({
    tiler,
    outside,
    openInside: () => undefined,
    keptInside: () => false,
    act: () => undefined,
  });
  return { sets, asked };
}

const from = { rect: { x: 10, y: 10, width: 40, height: 40 } };

describe("the keyboard when a set he pressed comes out", () => {
  it("stays where it is for a diff and a file set out as part of the set", async () => {
    const desk = aDeskOfPanes();
    await desk.sets.setOut({
      things: [
        { kind: "diff", sessionId: "s" },
        { kind: "file", path: "notes.md" },
      ],
      from,
    });
    expect(desk.asked.map((one) => one.focus)).toEqual([false, false]);
  });

  it("goes to the conversation he opened by the press", async () => {
    const desk = aDeskOfPanes();
    await desk.sets.setOut({
      things: [
        { kind: "conversation", sessionId: "s" },
        { kind: "diff", sessionId: "s" },
      ],
      from,
    });
    expect(desk.asked).toEqual([
      { spec: { kind: "conversation", sessionId: "s" }, focus: true },
      { spec: { kind: "diff", sessionId: "s" }, focus: false },
    ]);
  });
});
