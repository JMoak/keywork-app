import { describe, expect, it } from "vitest";
import { surfaceChannels } from "./channels.ts";
import { surfaceBench } from "./testing.ts";

function aBenchBehind(inFront: boolean) {
  const bench = surfaceBench();
  bench.ports.stance = { inFront: () => inFront, keptFree: () => [] };
  return bench;
}

describe("a pane's window and the keyboard while the stead is behind", () => {
  it("is never given the keyboard because the console's page asked for it", async () => {
    const bench = aBenchBehind(false);
    const diff = bench.open("kw-surface:1");
    await bench.show({ id: "kw-surface:1", origin: "keeper", focus: false });
    await bench.ask(surfaceChannels.focus, "kw-surface:1");
    expect(diff.focused).toBe(false);
    expect(diff.calls).not.toContain("focus");
  });

  it("is given it for the conversation he opened, and when the stead is in front", async () => {
    const behind = aBenchBehind(false);
    const conversation = behind.open("kw-surface:1");
    await behind.show({ id: "kw-surface:1", origin: "keeper", focus: true });
    expect(conversation.focused).toBe(true);
    const inFront = aBenchBehind(true);
    const pane = inFront.open("kw-surface:1");
    await inFront.ask(surfaceChannels.focus, "kw-surface:1");
    expect(pane.focused).toBe(true);
  });
});
