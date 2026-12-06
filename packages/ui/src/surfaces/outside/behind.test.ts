import { overlaps } from "@keywork-app/habitat";
import { describe, expect, it } from "vitest";
import { outsideMetrics } from "../feel/arrange.ts";
import { grownBy, liesWithin } from "../feel/pattern-rects.ts";
import type { Desk, DeskDisplay, ScreenRect } from "../port.ts";
import { keptFree, standInBehind, trayCorner, withTheConsoleAway } from "./behind.ts";
import { restingPlaces, type Seeking, steadily, troupePlaces } from "./resting.ts";

const laptop: DeskDisplay = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
  scaleFactor: 1,
};

const sideMonitor: DeskDisplay = {
  bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
  workArea: { x: 1920, y: 0, width: 2560, height: 1400 },
  scaleFactor: 1,
};

const companion: ScreenRect = { x: 1680, y: 800, width: 220, height: 220 };

const maximised: Desk = {
  console: laptop.workArea,
  consoleMaximized: true,
  workArea: laptop.workArea,
  displays: [laptop, sideMonitor],
  cursor: { x: 1790, y: 910 },
};

const windowed: Desk = {
  ...maximised,
  console: { x: 400, y: 100, width: 1100, height: 800 },
  consoleMaximized: false,
};

function behind(desk: Desk, keepFree: readonly ScreenRect[] = []): Desk {
  return { ...desk, behind: { keepFree } };
}

function cards(count: number): Seeking[] {
  return Array.from({ length: count }, (_, at) => ({
    id: `pane-${at}`,
    kind: "note",
    measured: undefined,
    last: undefined,
    wanted: "card",
  }));
}

function placesOf(desk: Desk, count: number): readonly ScreenRect[] | undefined {
  return troupePlaces({ desk, arriving: cards(count), standing: keptFree(desk) }, steadily)?.places;
}

function crowds(seat: ScreenRect, kept: ScreenRect): boolean {
  return overlaps(grownBy(seat, outsideMetrics.gap - 1), kept);
}

describe("seats while the stead stands behind the keeper's other work", () => {
  it("leaves the desk as it is while the stead is in front", () => {
    expect(withTheConsoleAway(windowed)).toBe(windowed);
  });

  it("deals on the whole work area where a console filling it left no room beside it", () => {
    expect(placesOf(maximised, 4)).toBeUndefined();
    const places = placesOf(withTheConsoleAway(behind(maximised)), 4);
    expect(places).toHaveLength(4);
    for (const seat of places ?? []) expect(liesWithin(laptop.workArea, seat)).toBe(true);
    expect(places?.every((seat) => overlaps(seat, maximised.console))).toBe(true);
  });

  it("keeps every seat clear of the companion, for a few cards and for a dozen", () => {
    const desk = withTheConsoleAway(behind(windowed, [companion]));
    for (const count of [3, 12]) {
      const places = placesOf(desk, count);
      expect(places).toHaveLength(count);
      expect(places?.filter((seat) => crowds(seat, companion))).toEqual([]);
    }
  });

  it("seats the keeper's own panes clear of the companion as well", () => {
    const desk = withTheConsoleAway(behind(windowed, [companion]));
    const { places } = restingPlaces(desk, cards(2), keptFree(desk));
    expect(places.filter((seat) => crowds(seat, companion))).toEqual([]);
    for (const seat of places) expect(liesWithin(laptop.workArea, seat)).toBe(true);
  });

  it("keeps clear of everything kept free, not only what stands for the app", () => {
    const panel: ScreenRect = { x: 40, y: 40, width: 360, height: 260 };
    const desk = withTheConsoleAway(behind(windowed, [companion, panel]));
    const places = placesOf(desk, 6) ?? [];
    expect(places).toHaveLength(6);
    expect(places.filter((seat) => crowds(seat, companion) || crowds(seat, panel))).toEqual([]);
  });

  it("sets out on the display where the keeper pressed", () => {
    const pressed: ScreenRect = { x: 3000, y: 600, width: 300, height: 48 };
    const desk = withTheConsoleAway(behind(windowed), pressed);
    expect(desk.workArea).toEqual(sideMonitor.workArea);
    for (const seat of placesOf(desk, 4) ?? []) {
      expect(liesWithin(sideMonitor.workArea, seat)).toBe(true);
    }
  });

  it("comes from the companion, or from the corner where the app sits in the tray", () => {
    expect(standInBehind(windowed)).toBeUndefined();
    expect(standInBehind(withTheConsoleAway(behind(windowed, [companion])))).toEqual(companion);
    const fromTheTray = standInBehind(withTheConsoleAway(behind(windowed)));
    expect(fromTheTray).toBeDefined();
    if (fromTheTray === undefined) return;
    expect(liesWithin(laptop.workArea, fromTheTray)).toBe(true);
    expect(fromTheTray.x + fromTheTray.width).toBe(1920);
    expect(fromTheTray.y + fromTheTray.height).toBe(1032);
  });

  it("finds the tray's corner by where the taskbar takes the display's edge", () => {
    const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
    const at = (workArea: ScreenRect) => trayCorner({ bounds, workArea, scaleFactor: 1 });
    expect(at({ x: 0, y: 0, width: 1920, height: 1032 })).toMatchObject({ x: 1920, y: 1032 });
    expect(at({ x: 0, y: 48, width: 1920, height: 1032 })).toMatchObject({ x: 1920, y: 48 });
    expect(at({ x: 64, y: 0, width: 1856, height: 1080 })).toMatchObject({ x: 64, y: 1080 });
  });
});
