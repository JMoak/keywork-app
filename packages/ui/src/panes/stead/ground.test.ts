import { createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { createKeysHeld } from "./ground.tsx";

afterEach(() => {
  document.body.replaceChildren();
});

function aTown() {
  const town = document.createElement("section");
  const elsewhere = document.createElement("div");
  document.body.append(town, elsewhere);
  return createRoot((dispose) => {
    const [focused, setFocused] = createSignal(false);
    const held = createKeysHeld(focused, () => town);
    const key = (at: Element): void => {
      at.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
    };
    const point = (at: Element): void => {
      at.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    };
    return { town, elsewhere, held, setFocused, key, point, dispose };
  });
}

describe("when the town holds the keyboard by his act", () => {
  it("never at rest: the only pane, or the first one when the stead opens, holds nothing", () => {
    const at = aTown();
    at.setFocused(true);
    expect(at.held()).toBe(false);
    at.dispose();
  });

  it("from a key pressed in it, or a key that brought the keyboard there, until it leaves", () => {
    const at = aTown();
    at.setFocused(true);
    at.key(at.town);
    expect(at.held()).toBe(true);
    at.setFocused(false);
    expect(at.held()).toBe(false);
    at.key(at.elsewhere);
    at.setFocused(true);
    expect(at.held()).toBe(true);
    at.dispose();
  });

  it("not from a press of the pointer, which shows the controls by pointing, nor from keys typed elsewhere", () => {
    const at = aTown();
    at.point(at.town);
    at.setFocused(true);
    expect(at.held()).toBe(false);
    at.key(at.elsewhere);
    expect(at.held()).toBe(false);
    at.key(at.town);
    expect(at.held()).toBe(true);
    at.point(at.elsewhere);
    expect(at.held()).toBe(false);
    at.dispose();
  });
});
