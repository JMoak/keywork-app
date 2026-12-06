import { type Extent, overlaps } from "@keywork-app/habitat";
import { outsideMetrics } from "../feel/arrange.ts";
import { bottomOf, rightOf, spanning } from "../feel/pattern-rects.ts";
import type { Desk, ScreenRect } from "../port.ts";
import { areaHolding } from "./grid.ts";

// What the console keeps in sight while it is the ground of the screen, on the desk: the part
// panes are seated beside and come out of (the conversation and the feed), what is never
// covered (those, and whatever stands beside the conversation), and where the town stands while
// panes are over the ground.
export interface GroundKept {
  readonly hub: ScreenRect;
  readonly keepFree: readonly ScreenRect[];
  readonly foot?: ScreenRect | undefined;
}

// Panes stand over the console's own window, on the side of the display beside what it keeps in
// sight, between whatever stands along that side's top and whatever stands on its floor. Their
// size is still the display's.
export function overTheGround(desk: Desk, kept: GroundKept): Desk {
  if (desk.ground !== undefined) return desk;
  const display = areaHolding(desk, kept.hub);
  const side = sideBeside(display, kept.hub);
  const over = roomBetween(side, kept.keepFree);
  const foot = kept.foot === undefined ? undefined : { town: kept.foot, over };
  return {
    ...desk,
    console: kept.hub,
    consoleMaximized: false,
    workArea: kept.foot === undefined ? over : roomBetween(side, [...kept.keepFree, kept.foot]),
    ground: { window: desk.console, keepFree: kept.keepFree, sizedBy: display, foot },
  };
}

// The town's foot given up: panes that cannot all stand above it may stand over it too.
export function overTheFoot(desk: Desk): Desk {
  const { ground } = desk;
  if (ground?.foot === undefined) return desk;
  return { ...desk, workArea: ground.foot.over, ground: { ...ground, foot: undefined } };
}

export function keptOnTheGround(desk: Desk): readonly ScreenRect[] {
  const { ground } = desk;
  if (ground === undefined) return [];
  return ground.foot === undefined ? ground.keepFree : [...ground.keepFree, ground.foot.town];
}

// Whether a place a pane stood in before still leaves what the ground keeps in sight uncovered.
export function clearOfTheGround(desk: Desk, rect: ScreenRect): boolean {
  if (desk.ground === undefined) return true;
  return ![desk.console, ...keptOnTheGround(desk)].some((kept) => overlaps(kept, rect));
}

// Where the console's own window stands, which the page's rectangles are measured from.
export function consoleWindowOf(desk: Desk): ScreenRect {
  return desk.ground?.window ?? desk.console;
}

// A size taken from the display, cut down to what the work area beside the ground can hold.
export function heldBeside(desk: Desk, size: Extent): Extent {
  if (desk.ground === undefined) return size;
  const { gap } = outsideMetrics;
  return {
    width: Math.min(size.width, desk.workArea.width - 2 * gap),
    height: Math.min(size.height, desk.workArea.height - 2 * gap),
  };
}

export function sizingAreaOf(desk: Desk): ScreenRect {
  return desk.ground?.sizedBy ?? desk.workArea;
}

const reachesAnEdgeWithin = 2 * outsideMetrics.gap;

function sideBeside(display: ScreenRect, hub: ScreenRect): ScreenRect {
  const left = spanning(display.x, display.y, Math.max(display.x, hub.x), bottomOf(display));
  const right = spanning(
    Math.min(rightOf(display), rightOf(hub)),
    display.y,
    rightOf(display),
    bottomOf(display),
  );
  return right.width > left.width ? right : left;
}

function roomBetween(side: ScreenRect, kept: readonly ScreenRect[]): ScreenRect {
  const within = kept.filter((rect) => overlaps(rect, side));
  const alongTheTop = within.filter((rect) => rect.y <= side.y + reachesAnEdgeWithin);
  const onTheFloor = within.filter(
    (rect) => bottomOf(rect) >= bottomOf(side) - reachesAnEdgeWithin,
  );
  const top = Math.max(side.y, ...alongTheTop.map(bottomOf));
  const floor = Math.min(bottomOf(side), ...onTheFloor.map((rect) => rect.y));
  return { ...side, y: top, height: Math.max(0, floor - top) };
}
