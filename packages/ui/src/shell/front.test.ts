import { keyworkProfile, steadProfile } from "@keywork-app/product";
import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import { coreActions } from "../keys/actions.ts";
import { keymapFromConfig } from "../keys/index.ts";
import type { Rect } from "../layout/index.ts";
import type { PaneSpec } from "../panes/index.ts";
import { steadPane } from "../panes/stead/index.tsx";
import {
  createFrontPreference,
  frontLook,
  frontToggleActionId,
  groundSeats,
  groundStanding,
  leaderLegendActs,
  standsOnTheGround,
  townRoom,
} from "./front.ts";
import type { PaneSlot } from "./tiler.ts";

const wide = { width: 1920, height: 1032 };
const mid = { width: 1280, height: 800 };
const narrow = { width: 900, height: 720 };

function apart(one: Rect, other: Rect): boolean {
  return (
    one.x + one.width <= other.x ||
    other.x + other.width <= one.x ||
    one.y + one.height <= other.y ||
    other.y + other.height <= one.y
  );
}

function slot(id: string, spec: PaneSpec, focused = false): PaneSlot {
  return { id, spec, focused, spawnRank: 0, rect: { x: 0, y: 0, width: 1, height: 1 } };
}

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const held = new Map<string, string>();
  return {
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
  };
}

describe("which layout stands when", () => {
  it("makes the town the ground only at home under a profile that starts with the creature", () => {
    expect(standsOnTheGround(steadProfile, true, "ground")).toBe(true);
    expect(standsOnTheGround(steadProfile, false, "ground")).toBe(false);
    expect(standsOnTheGround(steadProfile, true, "tiles")).toBe(false);
    expect(standsOnTheGround(keyworkProfile, true, "ground")).toBe(false);
  });

  it("starts from the profile's own layout and keeps the one he chose", () => {
    const storage = memoryStorage();
    createRoot((dispose) => {
      const first = createFrontPreference(storage, steadProfile);
      expect(first.layout()).toBe("ground");
      expect(createFrontPreference(storage, keyworkProfile).layout()).toBe("tiles");
      first.choose("tiles");
      expect(createFrontPreference(storage, steadProfile).layout()).toBe("tiles");
      dispose();
    });
  });
});

describe("where each region stands", () => {
  it.each([wide, mid])("keeps the three regions apart and in the console at %o", (screen) => {
    const { town, conversation, feed } = groundSeats(screen);
    expect(feed).toBeDefined();
    if (feed === undefined) return;
    expect(apart(town, conversation)).toBe(true);
    expect(apart(conversation, feed)).toBe(true);
    expect(town.x + town.width).toBeLessThan(conversation.x);
    expect(feed.x + feed.width).toBeLessThanOrEqual(screen.width);
    expect(conversation.width).toBeGreaterThanOrEqual(frontLook.conversation.leastPx);
  });

  it("lets the feed give way first below the width the picture holds at", () => {
    const { town, conversation, feed, rows } = groundSeats(narrow);
    expect(feed).toBeUndefined();
    expect(rows).toBeDefined();
    if (rows === undefined) return;
    expect(apart(rows, conversation)).toBe(true);
    expect(town.y + town.height).toBe(rows.y);
    expect(groundSeats({ ...narrow, width: frontLook.holdsFromPx }).feed).toBeDefined();
  });

  it("seats a thing that stays inside beside the conversation, and the town above it", () => {
    const seats = groundSeats(wide);
    expect(apart(seats.beside, seats.conversation)).toBe(true);
    expect(seats.beside.x + seats.beside.width).toBeLessThan(seats.conversation.x);
    const free = townRoom(seats, false);
    const shared = townRoom(seats, true);
    expect(free.height).toBe(wide.height - frontLook.handBandPx);
    expect(apart(shared, seats.beside)).toBe(true);
    expect(shared.height).toBeLessThan(free.height);
  });
});

describe("which pane stands where", () => {
  const town = slot("town", { kind: "stead" });
  const wren = slot("wren", { kind: "conversation", sessionId: "wren-talk" });
  const pip = slot("pip", { kind: "conversation", sessionId: "pip-talk" });
  const shell = slot("shell", { kind: "terminal" } as PaneSpec);
  const other = slot("other", { kind: "terminal" } as PaneSpec);

  it("puts the town under everything and the conversation last chosen in its seat", () => {
    const standing = groundStanding([town, wren, pip], wide, "pip");
    expect(standing.seatOf.get("town")).toBe("ground");
    expect(standing.seatOf.get("pip")).toBe("conversation");
    expect(standing.slots.find((held) => held.id === "town")?.rect).toEqual({
      x: 0,
      y: 0,
      ...wide,
    });
    expect(standing.slots.find((held) => held.id === "pip")?.rect).toEqual(
      groundSeats(wide).conversation,
    );
  });

  it("seats one other thing beside the conversation: the one he is in, else the one he was in last", () => {
    const focused = groundStanding([town, wren, shell, { ...other, focused: true }], wide, "wren");
    expect(focused.seatOf.get("other")).toBe("beside");
    expect(focused.seatOf.has("shell")).toBe(false);
    const recent = groundStanding([town, wren, shell, other], wide, "wren", ["wren", "shell"]);
    expect(recent.seatOf.get("shell")).toBe("beside");
    expect(recent.slots.find((held) => held.id === "shell")?.rect).toEqual(
      groundSeats(wide).beside,
    );
  });

  it("answers a press with what stands on top: the thing beside, the conversation, then the town", () => {
    const standing = groundStanding([town, wren, shell], wide, "wren");
    expect(standing.slots.map((held) => held.id)).toEqual(["shell", "wren", "town"]);
  });
});

describe("what left the screen keeps its key", () => {
  const keymap = keymapFromConfig();

  it("binds every act the town's controls show on pointing", () => {
    const moved = [
      "stead.turn-left",
      "stead.turn-right",
      "stead.isometric",
      "stead.eye",
      "stead.corners",
      "stead.map",
      "stead.style",
      "stead.light",
      "stead.quiet",
      "stead.note",
      "stead.project",
    ];
    for (const action of moved) {
      expect(steadPane.localActions?.[action], action).toBeDefined();
      expect(keymap.describe(action), action).toBeDefined();
    }
  });

  it("binds what the leader names, the feed, the trust question and the palette", () => {
    const kept = [
      ...leaderLegendActs.map(([action]) => action),
      "feed.focus",
      "feed.needs",
      "trust.workspace",
      "palette.go",
      "help.toggle",
      "companion.toggle",
      "pane.inside-all",
    ];
    for (const action of kept) expect(keymap.describe(action), action).toBeDefined();
  });

  it("keeps the older layout one palette command away", () => {
    expect(coreActions[frontToggleActionId]?.command?.name).toBe("front");
  });
});
