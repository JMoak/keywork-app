import { createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CompanionHost, Presence } from "../companion/port.ts";
import { smallSteadTimes } from "./picks.ts";
import { createCompanionTurn } from "./turn.ts";

afterEach(() => {
  vi.useRealTimers();
});

const floating: Presence = { mode: "floating", window: "shown", reason: "" };
const companionAt = { x: 1700, y: 900, width: 96, height: 96 };

function aTurn() {
  const told: string[] = [];
  const presenceSeen = new Set<(presence: Presence) => void>();
  const companion = {
    presence: async () => floating,
    onPresenceChanged: (listener: (presence: Presence) => void) => {
      presenceSeen.add(listener);
      return () => presenceSeen.delete(listener);
    },
    hide: async () => {
      told.push("companion hides");
      for (const listener of presenceSeen) listener({ ...floating, window: "none" });
    },
    show: async () => {
      told.push("companion shows");
      for (const listener of presenceSeen) listener(floating);
    },
  } as unknown as CompanionHost;
  return createRoot((dispose) => {
    const [panelShown, setPanelShown] = createSignal(false);
    const turn = createCompanionTurn({
      companion,
      stands: () => "behind",
      panelShown,
      kit: () => undefined,
      switchOn: () => undefined,
      say: () => undefined,
    });
    return { turn, told, setPanelShown, dispose };
  });
}

describe("the turn from the companion into the small panel", () => {
  it("keeps the companion showing until the panel has faded in over it, as the turn back does", async () => {
    vi.useFakeTimers();
    const at = aTurn();
    await vi.advanceTimersByTimeAsync(0);
    expect(at.turn.companionThere()).toBe(true);

    const turning = at.turn.intoThePanel(companionAt);
    expect(at.turn.companionThere()).toBe(false);
    await vi.advanceTimersByTimeAsync(smallSteadTimes.turnsIntoMs * 2);
    expect(at.told).toEqual([]);

    at.setPanelShown(true);
    await vi.advanceTimersByTimeAsync(smallSteadTimes.turnsIntoMs - 1);
    expect(at.told).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await turning;
    expect(at.told).toEqual(["companion hides"]);
    at.dispose();
  });
});
