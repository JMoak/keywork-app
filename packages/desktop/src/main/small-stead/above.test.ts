import { describe, expect, it } from "vitest";
import type { Act, ActPart, ScreenRect } from "../surfaces/channels.ts";
import { panesHelper } from "../surfaces/helper.ts";
import { fakeHelperPipes, helperParentPid } from "../surfaces/testing.ts";
import { standsAbove } from "./above.ts";

const panel: ScreenRect = { x: 1500, y: 780, width: 360, height: 260 };
const seat: ScreenRect = { x: 200, y: 100, width: 640, height: 480 };
const spring = { durationMs: 400, bounce: 0 };

function entering(from: ScreenRect, pressed: boolean): ActPart {
  const show = {
    id: "pane-1",
    bounds: seat,
    origin: "keeper" as const,
    focus: false,
    follows: true,
    backdrop: "#000000",
    title: "work",
    ...(pressed && { onTop: true }),
  };
  return {
    id: "pane-1",
    to: seat,
    atMs: 0,
    spring,
    entering: { show, how: { style: "unfold", from, fadeMs: 120, bounce: 0 } },
  };
}

const act = (...parts: ActPart[]): Act => ({ parts, moves: [] });

describe("when an act travels above every other window", () => {
  it("does when it comes out of the small stead or the companion, or goes back into one", () => {
    const row = { x: 1510, y: 960, width: 340, height: 28 };
    expect(standsAbove(act(entering(row, true)), { inFront: true, keptFree: [panel] })).toBe(true);
    const goingBack: ActPart = {
      id: "pane-1",
      to: row,
      atMs: 0,
      spring,
      leaving: { style: "fold", fadeMs: 120 },
    };
    expect(standsAbove(act(goingBack), { inFront: true, keptFree: [panel] })).toBe(true);
  });

  it("does for a set he pressed for while the stead is behind, and not for one while it is in front", () => {
    const building = { x: 600, y: 300, width: 40, height: 40 };
    expect(standsAbove(act(entering(building, true)), { inFront: false, keptFree: [] })).toBe(true);
    expect(standsAbove(act(entering(building, true)), { inFront: true, keptFree: [panel] })).toBe(
      false,
    );
    expect(standsAbove(act(entering(building, false)), { inFront: false, keptFree: [panel] })).toBe(
      false,
    );
  });
});

describe("the word above on the mover's line", () => {
  const part = { window: "1a2b", at: seat, to: seat, afterMs: 0, spring };

  it("goes only to a mover that said it knows it, after its greeting", () => {
    const older = fakeHelperPipes();
    const before = panesHelper(older, helperParentPid);
    older.says(`ready 2 ${helperParentPid} scaled`);
    before.plan(1, [part], true);
    expect(older.written.at(-1)).toMatch(/^plan 1 1a2b@/);

    const newer = fakeHelperPipes();
    const knowing = panesHelper(newer, helperParentPid);
    newer.says(`ready 2 ${helperParentPid} scaled`);
    newer.says("knows above");
    expect(knowing.craft().above).toBe(true);
    knowing.plan(2, [part], true);
    knowing.plan(3, [part]);
    expect(newer.written.at(-2)).toMatch(/^plan 2 above 1a2b@/);
    expect(newer.written.at(-1)).toMatch(/^plan 3 1a2b@/);
  });
});
