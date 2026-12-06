import { describe, expect, it } from "vitest";
import { companionMenu, sizeStops } from "./menu.ts";

describe("companionMenu", () => {
  it("always offers Open, the stead, Hide, Still, Quiet, Size and Settings, in that order", () => {
    const items = companionMenu({
      still: true,
      quiet: false,
      size: 125,
      creatures: [{ slug: "pip", name: "Pip" }],
    });
    expect(items.map((item) => ("label" in item ? item.label : "—"))).toEqual([
      "Open the console",
      "Show the stead",
      "—",
      "Hide",
      "Still",
      "Quiet",
      "Size",
      "—",
      "Settings…",
    ]);
    expect(items[4]).toEqual({ kind: "toggle", label: "Still", action: "still", checked: true });
    const size = items[6];
    if (size?.kind !== "submenu") throw new Error("no size submenu");
    expect(size.items.filter((item) => item.kind === "choice").map((item) => item.label)).toEqual(
      sizeStops.map((stop) => `${stop}%`),
    );
    expect(size.items.find((item) => item.kind === "choice" && item.chosen)).toMatchObject({
      payload: "125",
    });
    expect(size.items.at(-1)).toEqual({
      kind: "action",
      label: "Reset",
      action: "size",
      payload: "100",
    });
  });

  it("offers Companion only when there is more than one: whoever needs you, or one creature it stays as", () => {
    const state = {
      still: false,
      quiet: false,
      size: 100,
      creatures: [
        { slug: "pip", name: "Pip" },
        { slug: "moss", name: "Moss" },
      ],
    };
    const choicesOf = (items: ReturnType<typeof companionMenu>) => {
      const who = items.find((item) => item.kind === "submenu" && item.label === "Companion");
      if (who?.kind !== "submenu") throw new Error("no choice of who stands");
      return who.items;
    };
    const need = {
      kind: "choice",
      label: "Whoever needs you",
      action: "switch-creature",
      payload: "whoever-needs-you",
    };
    expect(choicesOf(companionMenu(state))).toEqual([
      { ...need, chosen: true },
      { kind: "choice", label: "Pip", action: "switch-creature", payload: "pip", chosen: false },
      { kind: "choice", label: "Moss", action: "switch-creature", payload: "moss", chosen: false },
    ]);
    expect(choicesOf(companionMenu({ ...state, staysAs: "moss" }))).toEqual([
      { ...need, chosen: false },
      { kind: "choice", label: "Pip", action: "switch-creature", payload: "pip", chosen: false },
      { kind: "choice", label: "Moss", action: "switch-creature", payload: "moss", chosen: true },
    ]);
    expect(choicesOf(companionMenu({ ...state, staysAs: "gone" }))[0]).toEqual({
      ...need,
      chosen: true,
    });
    expect(
      companionMenu({ ...state, creatures: [{ slug: "pip", name: "Pip" }] }).some(
        (item) => item.kind === "submenu" && item.label === "Companion",
      ),
    ).toBe(false);
  });
});
