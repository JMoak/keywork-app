import { describe, expect, it } from "vitest";
import { type Stance, type StanceFacts, stanceRelay } from "./stance.ts";

const console = "1001";
const pane = "2002";
const companion = "3003";
const editor = "4004";

interface Desktop {
  readonly facts: StanceFacts;
  heard: Stance["stands"][];
  relay: ReturnType<typeof stanceRelay>;
  set(change: Partial<StanceFacts>): void;
  consoleIs(state: { visible?: boolean; minimized?: boolean }): void;
}

function desktop(start: Partial<StanceFacts> = {}): Desktop {
  const facts: StanceFacts = {
    consoles: [{ handle: console, visible: true, minimized: false }],
    panes: [pane],
    focused: console,
    foreground: console,
    ...start,
  };
  const now = { facts };
  const relay = stanceRelay(() => now.facts);
  const heard: Stance["stands"][] = [];
  const set = (change: Partial<StanceFacts>): void => {
    now.facts = { ...now.facts, ...change };
    relay.changed();
  };
  relay.onChange((stance) => heard.push(stance.stands));
  return {
    get facts() {
      return now.facts;
    },
    heard,
    relay,
    set,
    consoleIs: ({ visible = true, minimized = false }) =>
      set({ consoles: [{ handle: console, visible, minimized }] }),
  };
}

describe("whether the stead is in front of the keeper or behind his other work", () => {
  it("is in front while the console is shown and is the window he is in", () => {
    expect(desktop().relay.now()).toEqual({ stands: "in-front", consoleShown: true });
  });

  it("goes behind when he switches to another app, and comes back when he returns", () => {
    const desk = desktop();
    desk.set({ focused: undefined, foreground: editor });
    desk.set({ focused: console, foreground: console });
    expect(desk.heard).toEqual(["behind", "in-front"]);
  });

  it("goes behind the moment the console loses focus, before the foreground is read again", () => {
    const desk = desktop();
    desk.set({ focused: undefined });
    expect(desk.relay.now().stands).toBe("behind");
  });

  it("stays in front while he works in one of its panes outside", () => {
    const desk = desktop();
    desk.set({ focused: pane, foreground: pane });
    expect(desk.heard).toEqual([]);
  });

  it("is behind when the companion or another window of the app holds the keyboard", () => {
    const desk = desktop();
    desk.set({ focused: companion, foreground: companion });
    expect(desk.relay.now().stands).toBe("behind");
  });

  it("is behind when the console is hidden or minimised, even with a pane outside in use", () => {
    const desk = desktop({ focused: pane, foreground: pane });
    desk.consoleIs({ visible: false });
    expect(desk.relay.now()).toEqual({ stands: "behind", consoleShown: false });
    desk.consoleIs({ minimized: true });
    expect(desk.relay.now()).toEqual({ stands: "behind", consoleShown: false });
    desk.consoleIs({});
    expect(desk.heard).toEqual(["behind", "in-front"]);
  });

  it("tells a shown console behind another app from a hidden one", () => {
    const desk = desktop({ focused: undefined, foreground: editor });
    expect(desk.relay.now()).toEqual({ stands: "behind", consoleShown: true });
  });

  it("trusts the foreground over focus when a window took focus without coming to the front", () => {
    const desk = desktop({ focused: console, foreground: editor });
    expect(desk.relay.now().stands).toBe("behind");
    desk.set({ foreground: console });
    expect(desk.heard).toEqual(["in-front"]);
  });

  it("decides by focus alone where nothing watches the foreground", () => {
    const desk = desktop({ foreground: undefined });
    expect(desk.relay.now().stands).toBe("in-front");
    desk.set({ focused: undefined });
    expect(desk.heard).toEqual(["behind"]);
  });

  it("is in front through any one of several consoles", () => {
    const desk = desktop({
      consoles: [
        { handle: "1", visible: false, minimized: false },
        { handle: console, visible: true, minimized: false },
      ],
    });
    expect(desk.relay.now().stands).toBe("in-front");
  });

  it("tells its listeners only of a change, and stops when asked", () => {
    const desk = desktop();
    const late: string[] = [];
    const stop = desk.relay.onChange((stance) => late.push(stance.stands));
    desk.set({ panes: [] });
    desk.set({ focused: undefined });
    stop();
    desk.set({ focused: console });
    expect(desk.heard).toEqual(["behind", "in-front"]);
    expect(late).toEqual(["behind"]);
  });
});
