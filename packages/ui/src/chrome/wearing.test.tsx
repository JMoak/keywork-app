import { cleanup, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Outfit } from "../theme/attire.ts";
import { keyworkDay, keyworkNight, themeNamed } from "../theme/themes.ts";
import { PaneFrame } from "./pane-frame.tsx";
import { turnLook } from "./turn.ts";

const house: Outfit = { theme: keyworkNight, source: "window" };
const byPip: Outfit = { theme: keyworkDay, source: "creature", choice: "twin", by: "Pip" };
const hisOwn: Outfit = { theme: keyworkNight, source: "window", hand: true };

function framed(first: Outfit) {
  const [outfit, setOutfit] = createSignal<Outfit>(first);
  const { container } = render(() => (
    <PaneFrame name="report" state="idle" focused spawnRank={0} outfit={outfit()}>
      <textarea />
    </PaneFrame>
  ));
  const frame = container.querySelector(".kw-frame") as HTMLElement;
  const turns = vi.fn(() => ({ cancel: () => undefined }) as unknown as Animation);
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
  frame.animate = turns as unknown as HTMLElement["animate"];
  return { frame, setOutfit, turns };
}

describe("a frame whose theme changes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("arrives already in its theme, with no turn, and says who chose only in its attributes", () => {
    const { frame, turns } = framed(byPip);
    expect(frame.dataset.theme).toBe(keyworkDay.name);
    expect(frame.dataset.attire).toBe("creature");
    expect(frame.querySelector(".kw-frame-theme")).toBeNull();
    expect(turns).not.toHaveBeenCalled();
  });

  it("turns over when a creature chooses for it, and changes only at the middle", async () => {
    const { frame, setOutfit, turns } = framed(house);
    setOutfit(byPip);
    await Promise.resolve();
    expect(turns).toHaveBeenCalledTimes(1);
    expect(frame.hasAttribute("data-theme")).toBe(false);
    expect(frame.hasAttribute("data-attire")).toBe(false);
    vi.advanceTimersByTime(turnLook.ms / 2);
    expect(frame.dataset.theme).toBe(keyworkDay.name);
    expect(frame.dataset.attire).toBe("creature");
    vi.advanceTimersByTime(turnLook.ms / 2);
    setOutfit(hisOwn);
    await Promise.resolve();
    vi.advanceTimersByTime(turnLook.ms);
    expect(frame.hasAttribute("data-theme")).toBe(false);
    expect(turns).toHaveBeenCalledTimes(4);
  });

  it("swaps at once for a theme being tried on, and for one that only follows the window", () => {
    const nord = themeNamed("nord") ?? keyworkNight;
    const { frame, setOutfit, turns } = framed(house);
    setOutfit({ theme: nord, source: "pane", choice: "nord", hand: true, trying: true });
    expect(frame.dataset.theme).toBe("nord");
    setOutfit({ theme: keyworkDay, source: "pane", choice: "twin", hand: true });
    expect(frame.dataset.theme).toBe(keyworkDay.name);
    setOutfit({ theme: keyworkNight, source: "pane", choice: "twin", hand: true });
    expect(frame.dataset.theme).toBe(keyworkNight.name);
    expect(turns).not.toHaveBeenCalled();
  });

  it("waits while he types in it, unless the change is his own", async () => {
    const { frame, setOutfit, turns } = framed(house);
    const field = frame.querySelector("textarea") as HTMLTextAreaElement;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    field.focus();
    setOutfit(byPip);
    await Promise.resolve();
    vi.advanceTimersByTime(turnLook.ms);
    expect(frame.hasAttribute("data-theme")).toBe(false);
    expect(turns).not.toHaveBeenCalled();
    field.blur();
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(turnLook.ms);
    expect(frame.dataset.theme).toBe(keyworkDay.name);
    field.focus();
    setOutfit(hisOwn);
    await Promise.resolve();
    vi.advanceTimersByTime(turnLook.ms);
    expect(frame.hasAttribute("data-theme")).toBe(false);
  });
});
