import { createRoot, createSignal } from "solid-js";
import { describe, expect, it } from "vitest";
import { attireStorageKey, type CreatureTheme, createAttire, type Outfit } from "./attire.ts";
import { createWardrobe } from "./wardrobe.ts";

const storageKey = attireStorageKey("C:/src/pricing");

function turning(options: { window?: string; initial?: string } = {}) {
  const items: Record<string, string> =
    options.initial === undefined ? {} : { [storageKey]: options.initial };
  const storage = {
    getItem: (key: string) => items[key] ?? null,
    setItem: (key: string, value: string) => {
      items[key] = value;
    },
  };
  return createRoot((dispose) => {
    const [asked, setAsked] = createSignal<Record<string, CreatureTheme>>({});
    const [mayChoose, setMayChoose] = createSignal(true);
    const hands: string[] = [];
    const wardrobe = createWardrobe({
      serverThemes: () => [],
      apply: () => undefined,
      prefersDark: () => true,
      watchAppearance: () => () => undefined,
    });
    wardrobe.wear(options.window ?? "keywork-night");
    const attire = createAttire({
      wardrobe,
      arcOf: (paneId) => (paneId === "in-arc" ? "pricing" : undefined),
      dressable: (paneId) => paneId !== "tree",
      titleOf: (paneId) => paneId,
      storage,
      storageKey,
      themeAsked: (paneId) => asked()[paneId],
      creaturesMayChoose: mayChoose,
      onHisHand: (paneId) => hands.push(paneId),
    });
    return { attire, wardrobe, hands, setAsked, setMayChoose, storage, dispose };
  });
}

const worn = ({ theme, source, by }: Outfit) =>
  by === undefined ? [theme.name, source] : [theme.name, source, by];

describe("who chooses what a pane wears", () => {
  it("puts his own hand first, then the creature, then the arc, then the window", () => {
    const { attire, setAsked, dispose } = turning();
    expect(worn(attire.outfit("in-arc"))).toEqual(["keywork-night", "window"]);
    attire.wear({ kind: "arc", slug: "pricing" }, "nord");
    expect(worn(attire.outfit("in-arc"))).toEqual(["nord", "arc"]);
    setAsked({ "in-arc": { theme: "gruvbox-light", by: "Pip" } });
    expect(worn(attire.outfit("in-arc"))).toEqual(["gruvbox-light", "creature", "Pip"]);
    attire.wear({ kind: "pane", id: "in-arc" }, "rose-pine");
    expect(worn(attire.outfit("in-arc"))).toEqual(["rose-pine", "pane"]);
    attire.undress({ kind: "pane", id: "in-arc" });
    expect(worn(attire.outfit("in-arc"))).toEqual(["gruvbox-light", "creature", "Pip"]);
    dispose();
  });

  it("reads twin against what the pane would otherwise wear", () => {
    const { attire, wardrobe, setAsked, dispose } = turning();
    attire.wear({ kind: "arc", slug: "pricing" }, "nord");
    setAsked({ "in-arc": { theme: "twin" }, alone: { theme: "twin" } });
    expect(worn(attire.outfit("in-arc"))).toEqual(["nord-light", "creature"]);
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-day", "creature"]);
    wardrobe.wear("keywork-day");
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-night", "creature"]);
    dispose();
  });

  it("changes nothing for twin over a theme with no pair, and says why", () => {
    const { attire, setAsked, dispose } = turning({ window: "matte-black" });
    setAsked({ alone: { theme: "twin" }, named: { theme: "nord" }, lost: { theme: "solarized" } });
    expect(worn(attire.outfit("alone"))).toEqual(["matte-black", "window"]);
    expect(attire.notShown("alone")).toBe("no-twin");
    expect(worn(attire.outfit("named"))).toEqual(["nord", "creature"]);
    expect(attire.notShown("named")).toBeUndefined();
    expect(attire.notShown("lost")).toBe("no-such-theme");
    expect(attire.turnOver("alone")).toEqual({ refused: "matte-black has no light twin." });
    dispose();
  });

  it("keeps every window in his own theme while creatures may not choose", () => {
    const { attire, setAsked, setMayChoose, dispose } = turning();
    setAsked({ alone: { theme: "twin", by: "Pip" } });
    setMayChoose(false);
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-night", "window"]);
    expect(attire.notShown("alone")).toBe("turned-off");
    setMayChoose(true);
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-day", "creature", "Pip"]);
    dispose();
  });
});

describe("turning a pane over", () => {
  it("turns to the twin and back, and remembers the turn", () => {
    const { attire, hands, storage, dispose } = turning();
    expect(attire.turnOver("alone")).toMatchObject({ outfit: { source: "pane", choice: "twin" } });
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-day", "pane"]);
    expect(JSON.parse(storage.getItem(storageKey) ?? "{}")).toMatchObject({
      panes: { alone: "twin" },
    });
    attire.turnOver("alone");
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-night", "window"]);
    expect(hands).toEqual(["alone", "alone"]);
    dispose();
  });

  it("turns a theme he chose by name to that theme's own twin", () => {
    const { attire, dispose } = turning();
    attire.wear({ kind: "pane", id: "alone" }, "nord");
    attire.turnOver("alone");
    expect(worn(attire.outfit("alone"))).toEqual(["nord-light", "pane"]);
    attire.turnOver("alone");
    expect(worn(attire.outfit("alone"))).toEqual(["nord", "pane"]);
    dispose();
  });

  it("gives a pane a creature chose for back his own, and holds it against the creature", () => {
    const { attire, setAsked, dispose } = turning();
    setAsked({ alone: { theme: "nord", by: "Pip" } });
    const turned = attire.turnOver("alone");
    expect(turned).toMatchObject({ from: { source: "creature" }, outfit: { source: "window" } });
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-night", "window"]);
    setAsked({ alone: { theme: "gruvbox-light", by: "Pip" } });
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-night", "window"]);
    expect(attire.notShown("alone")).toBe("keepers-hand");
    attire.turnOver("alone");
    expect(worn(attire.outfit("alone"))).toEqual(["keywork-day", "pane"]);
    dispose();
  });

  it("starts clean once the pane is forgotten, so what is set out anew may be chosen for", () => {
    const { attire, setAsked, dispose } = turning();
    setAsked({ alone: { theme: "nord", by: "Pip" } });
    attire.turnOver("alone");
    attire.forget("alone");
    expect(worn(attire.outfit("alone"))).toEqual(["nord", "creature", "Pip"]);
    dispose();
  });

  it("leaves a pane that keeps the window's theme alone, in one sentence", () => {
    const { attire, hands, dispose } = turning();
    expect(attire.turnOver("tree")).toEqual({ refused: 'pane "tree" keeps the window\'s theme.' });
    expect(hands).toEqual([]);
    dispose();
  });
});
