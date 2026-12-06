import type { FeedItem, SteadPlace } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import type { FeedActed } from "../feed/index.ts";
import { feedItem } from "../feed/testing.ts";
import { type PanelPressSeams, pressInThePanel } from "./press.ts";

const from = { rect: { x: 1500, y: 800, width: 20, height: 24 }, rises: true };
const wren: SteadPlace = { kind: "workshop", creature: "wren" };
const garden: SteadPlace = { kind: "project", creature: "wren", directory: "/work/garden" };
const porch: SteadPlace = { kind: "porch" };

function pressing(opens: FeedActed | undefined, waiting?: FeedItem) {
  const heard: string[] = [];
  const seams: PanelPressSeams = {
    acts: {
      pressLatest: async (creature, _from, directory) => {
        heard.push(`latest ${creature}${directory === undefined ? "" : ` ${directory}`}`);
        return opens;
      },
      press: async (item) => {
        heard.push(`press ${typeof item === "string" ? item : item.id}`);
        return { ok: true };
      },
      goToNeedingHim: () => waiting,
    },
    forward: async () => {
      heard.push("forward");
    },
    pressInTheStead: (place) => heard.push(`in the stead ${place.kind}`),
    say: (line) => heard.push(`said ${line}`),
  };
  return { seams, heard };
}

describe("a press in the small stead", () => {
  it("sets out a creature's latest work, and a building's latest work there", async () => {
    const { seams, heard } = pressing({ ok: true });
    expect(await pressInThePanel(wren, from, seams)).toEqual({ kind: "opened" });
    expect(await pressInThePanel(garden, from, seams)).toEqual({ kind: "opened" });
    expect(heard).toEqual(["latest wren", "latest wren /work/garden"]);
  });

  it("brings the stead forward on what the press opens today when there is nothing to open", async () => {
    const { seams, heard } = pressing(undefined);
    expect(await pressInThePanel(garden, from, seams)).toEqual({ kind: "brought-forward" });
    expect(heard).toEqual(["latest wren /work/garden", "forward", "in the stead project"]);
  });

  it("opens the line to talk at a creature with nothing ready, and leaves the stead where it is", async () => {
    const { seams, heard } = pressing(undefined);
    const talking = { ...seams, talk: (creature: string) => void heard.push(`talk ${creature}`) };
    expect(await pressInThePanel(wren, from, talking)).toEqual({ kind: "talking" });
    expect(await pressInThePanel(garden, from, talking)).toEqual({ kind: "brought-forward" });
    expect(heard).toEqual([
      "latest wren",
      "talk wren",
      "latest wren /work/garden",
      "forward",
      "in the stead project",
    ]);
  });

  it("says why when the feed refuses, and stays where it is", async () => {
    const { seams, heard } = pressing({ ok: false, said: "That has left the feed." });
    expect(await pressInThePanel(wren, from, seams)).toEqual({
      kind: "refused",
      said: "That has left the feed.",
    });
    expect(heard).toEqual(["latest wren", "said That has left the feed."]);
  });

  it("goes from the porch to what needs him, or to the stead when that opens nothing", async () => {
    const asks = feedItem("ask", 3, {
      state: "needs-you",
      set: { by: "engine", out: false, things: [thing()] },
    });
    const waiting = pressing(undefined, asks);
    expect(await pressInThePanel(porch, from, waiting.seams)).toEqual({ kind: "opened" });
    expect(waiting.heard).toEqual(["press ask"]);
    const nothing = pressing(undefined, feedItem("grants", 4, { state: "needs-you" }));
    expect(await pressInThePanel(porch, from, nothing.seams)).toEqual({ kind: "brought-forward" });
    expect(nothing.heard).toEqual(["forward", "in the stead porch"]);
  });
});

function thing() {
  return {
    setting: "s1",
    standing: "ready" as const,
    kind: "thread" as const,
    ref: "session-ask",
    title: null,
  };
}
