import { overlaps } from "@keywork-app/habitat";
import { afterEach, describe, expect, it } from "vitest";
import type { Screen } from "../../layout/index.ts";
import { groundKept, groundSeats } from "../../shell/front.ts";
import type { OutsideKind } from "../feel/arrange.ts";
import { dealsToTry } from "../feel/arrangements.ts";
import type { Desk, ScreenRect } from "../port.ts";
import { fakeDesktop, turn } from "../runtime/testing.ts";
import { createPanesOutside, type Tenant } from "./panes-outside.tsx";

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  document.body.replaceChildren();
});

const wide: Screen = { width: 1920, height: 1032 };
const mid: Screen = { width: 1280, height: 800 };

function coveringDesk(screen: Screen): Desk {
  const whole = { x: 0, y: 0, ...screen };
  const { conversation } = groundSeats(screen);
  return {
    console: whole,
    consoleMaximized: true,
    workArea: whole,
    displays: [{ bounds: whole, workArea: whole, scaleFactor: 1 }],
    cursor: { x: conversation.x + conversation.width / 2, y: screen.height - 40 },
  };
}

interface PressedAs {
  readonly on?: "item" | "place";
  readonly lead?: boolean;
  readonly kinds?: readonly OutsideKind[];
}

function overTheGround(screen: Screen, besideTaken = false) {
  const desktop = fakeDesktop();
  const kept = groundKept(groundSeats(screen), besideTaken, screen);
  const roomAsked: string[] = [];
  const cameHome: string[] = [];
  const outside = createPanesOutside({
    port: { ...desktop.port, desk: async () => coveringDesk(screen) },
    windows: { open: desktop.open },
    motion: () => ({ reducedMotion: true, tier: "interact" }),
    backdrop: () => "backdrop-token",
    insideHint: () => undefined,
    refused: () => undefined,
    desktopRefused: () => undefined,
    makeRoom: async (asked) => {
      roomAsked.push(asked.company ?? "");
      return asked.desk;
    },
    ground: () => kept,
  });
  cleanups.push(outside.dispose, desktop.closeEverything);
  const tenant = (key: string, kind: OutsideKind = "note"): Tenant => {
    const home = document.createElement("div");
    const body = document.createElement("section");
    body.className = "kw-frame";
    body.textContent = key;
    home.append(body);
    document.body.append(home);
    return {
      key,
      body,
      kind,
      facts: () => ({ title: key, hueRank: 0, state: "idle" }),
      left: () => undefined,
      placed: () => undefined,
      cameHome: () => void cameHome.push(key),
      askedInside: () => undefined,
    };
  };
  const setOut = async (count: number): Promise<ReadonlyMap<string, ScreenRect>> => {
    await turn();
    const sending = { origin: "creature", focus: false, follows: true, company: "turn" } as const;
    await Promise.all(
      Array.from({ length: count }, (_, at) => outside.send(tenant(`thing-${at}`), sending)),
    );
    for (let turns = 0; turns < 6; turns += 1) await turn();
    return outside.places();
  };
  const pressSet = async (count: number, asked: PressedAs = {}) => {
    await turn();
    const pressed =
      asked.on === "place"
        ? { rect: { x: 300, y: 720, width: 64, height: 64 }, rises: true }
        : { rect: { x: screen.width - 320, y: 120, width: 300, height: 60 } };
    const sending = {
      origin: "keeper",
      focus: false,
      follows: true,
      by: "creature",
      company: "turn",
      arranging: true,
      pressed,
      onTop: true,
    } as const;
    const keys = Array.from({ length: count }, (_, at) => `thing-${at}`);
    keys.forEach((key, at) => void outside.send(tenant(key, asked.kinds?.[at]), sending));
    for (let turns = 0; turns < 3; turns += 1) await turn();
    const led = asked.lead === true;
    return outside.arrange({
      keys,
      instruction: { kind: "dealt", deals: (dealt) => dealsToTry({ led }, dealt) },
      lead: led ? keys[0] : undefined,
      pressed,
      onTop: true,
    });
  };
  return { kept, setOut, pressSet, roomAsked, cameHome, places: () => outside.places() };
}

// A pressed set's windows arrive one after another over real time, and a turn of the timer is
// about fifteen milliseconds on Windows and about one on Linux: wait for the windows, not for turns.
async function untilStanding(
  places: () => ReadonlyMap<string, ScreenRect>,
  count: number,
): Promise<void> {
  const deadline = performance.now() + 5_000;
  while (places().size < count && performance.now() < deadline) await turn();
  for (let turns = 0; turns < 3; turns += 1) await turn();
}

function overlappingPairs(rects: readonly ScreenRect[]): number {
  return rects.flatMap((one, at) => rects.slice(at + 1).filter((other) => overlaps(one, other)))
    .length;
}

describe("windows a creature sets out while the town is the ground", () => {
  it.each([
    [1, wide],
    [4, wide],
    [8, wide],
    [12, wide],
    [1, mid],
    [4, mid],
    [8, mid],
    [12, mid],
  ])(
    "seat %i over the town at %o, never over the conversation or the feed",
    async (count, screen) => {
      const { kept, setOut, roomAsked, cameHome } = overTheGround(screen);
      const places = [...(await setOut(count)).values()];
      expect(places.length + cameHome.length).toBe(count);
      expect(places.length).toBeGreaterThan(0);
      for (const place of places) {
        expect(place.x + place.width).toBeLessThanOrEqual(kept.hub.x);
        expect(place.y + place.height).toBeLessThanOrEqual(screen.height);
        expect(kept.keepFree.filter((free) => overlaps(free, place))).toEqual([]);
      }
      expect(overlappingPairs(places)).toBe(0);
      expect(roomAsked).toEqual([]);
    },
  );

  it("keep the town's foot in view while they can stand above it, and give it up only when they cannot", async () => {
    const few = overTheGround(wide);
    const fewPlaces = [...(await few.setOut(4)).values()];
    expect(fewPlaces).toHaveLength(4);
    const foot = few.kept.foot as ScreenRect;
    expect(fewPlaces.filter((place) => overlaps(place, foot))).toEqual([]);
    const lone = overTheGround(mid);
    const [alone] = [...(await lone.setOut(1)).values()];
    expect(overlaps(alone as ScreenRect, lone.kept.foot as ScreenRect)).toBe(false);
    const crowd = overTheGround(wide);
    const crowded = [...(await crowd.setOut(8)).values()];
    expect(crowded).toHaveLength(8);
    expect(crowded.some((place) => overlaps(place, foot))).toBe(true);
  });

  it("give up the town's foot for a set he pressed that cannot all stand above it", async () => {
    const few = await overTheGround(wide).pressSet(4);
    const many = await overTheGround(wide).pressSet(8);
    expect(few !== "desktop-refused" && few?.seated).toHaveLength(4);
    expect(many !== "desktop-refused" && many?.seated).toHaveLength(8);
    expect(many !== "desktop-refused" && many?.unseated).toEqual([]);
  });

  it("seat a set pressed on a place as one pressed on an item: above the town's foot where it can, a set with a lead too", async () => {
    const standing = async (pressedAs: PressedAs) => {
      const ground = overTheGround(wide);
      const arranged = await ground.pressSet(2, pressedAs);
      await untilStanding(ground.places, 2);
      const places = [...ground.places().values()];
      const foot = ground.kept.foot as ScreenRect;
      return {
        seated: arranged === "desktop-refused" ? [] : arranged?.seated,
        places,
        overTheFoot: places.filter((place) => overlaps(place, foot)),
      };
    };
    const fromAnItem = await standing({ on: "item" });
    const fromAPlace = await standing({
      on: "place",
      lead: true,
      kinds: ["diff", "conversation"],
    });
    for (const pressed of [fromAnItem, fromAPlace]) {
      expect(pressed.seated).toHaveLength(2);
      expect(pressed.places).toHaveLength(2);
      expect(pressed.overTheFoot).toEqual([]);
    }
    expect(fromAPlace.places.map((place) => place.height)).toEqual(
      fromAnItem.places.map((place) => place.height),
    );
  });

  it("leave whatever stands beside the conversation uncovered", async () => {
    const { kept, setOut } = overTheGround(wide, true);
    const beside = groundSeats(wide).beside;
    expect(kept.keepFree).toContainEqual(beside);
    const places = [...(await setOut(8)).values()];
    expect(places.length).toBeGreaterThan(0);
    expect(places.filter((place) => overlaps(place, beside))).toEqual([]);
  });
});
