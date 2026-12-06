import { overlaps } from "@keywork-app/habitat";
import { actMetrics } from "../feel/act.ts";
import { bottomOf, keptWithin, rightOf } from "../feel/pattern-rects.ts";
import type { Desk, DeskDisplay, ScreenPoint, ScreenRect } from "../port.ts";
import { keptOnTheGround } from "./ground.ts";

// While the stead stands behind other work nothing is placed beside the console, which may not be
// on screen at all. What is kept free for the app takes the console's part: seats are dealt beside
// it, which is the work area clear of it, and what comes from nowhere in particular comes from
// it. With nothing kept free the part goes to a point at the corner of the work area where the app
// sits in the tray, so the rooms beside it are the whole work area. A press, when there is one,
// chooses the display.
export function withTheConsoleAway(desk: Desk, pressed?: ScreenRect): Desk {
  const { behind } = desk;
  if (behind === undefined) return desk;
  const display = displayHolding(desk, pressed ?? behind.keepFree[0] ?? desk.console);
  const keptHere = behind.keepFree.filter((rect) => overlaps(rect, display.bounds));
  const pressedIn = pressed === undefined ? undefined : centreOf(pressed);
  const hub =
    keptHere.find((rect) => pressedIn !== undefined && holds(rect, pressedIn)) ??
    keptHere[0] ??
    trayCorner(display);
  return { ...desk, console: hub, consoleMaximized: false, workArea: display.workArea };
}

// Where a set he pressed for is seated while the stead is behind: on the half of the work area
// nearest what he pressed, so it sits beside his other work and does not cover it, or across the
// whole work area. In front it keeps the seating it has.
export type PressedSeating = "half" | "whole";

export const pressedSeating: PressedSeating = "half";

// The halves part the work area across its longer side: left and right on a wide display, top and
// bottom on a tall one. What is kept free for the app stays where it is; the tray's corner, which
// stands for it when nothing is, is drawn into the half.
export function onTheHalfPressed(
  desk: Desk,
  pressed: ScreenRect | undefined,
  seating: PressedSeating = pressedSeating,
): Desk {
  if (desk.behind === undefined || pressed === undefined || seating === "whole") return desk;
  const area = desk.workArea;
  const at = centreOf(pressed);
  const wide = area.width >= area.height;
  const first = wide
    ? { ...area, width: Math.round(area.width / 2) }
    : { ...area, height: Math.round(area.height / 2) };
  const second = wide
    ? { ...area, x: rightOf(first), width: area.width - first.width }
    : { ...area, y: bottomOf(first), height: area.height - first.height };
  const nearFirst = wide ? at.x < rightOf(first) : at.y < bottomOf(first);
  const half = nearFirst ? first : second;
  const hub =
    desk.console.width > 0 || desk.console.height > 0
      ? desk.console
      : {
          ...desk.console,
          x: Math.min(Math.max(desk.console.x, half.x), rightOf(half)),
          y: Math.min(Math.max(desk.console.y, half.y), bottomOf(half)),
        };
  return { ...desk, console: hub, workArea: half };
}

export function keptFree(desk: Desk): readonly ScreenRect[] {
  return [...(desk.behind?.keepFree ?? []), ...keptOnTheGround(desk)];
}

// What stands for the stead on a desk it is behind: what is kept free for it, or a creature's room
// at the tray's corner when nothing is.
export function standInBehind(desk: Desk): ScreenRect | undefined {
  if (desk.behind === undefined) return undefined;
  const { console: hub, workArea } = desk;
  if (hub.width > 0 && hub.height > 0) return hub;
  const { width, height } = actMetrics.creatureSpot;
  return keptWithin(workArea, { x: hub.x - width / 2, y: hub.y - height / 2, width, height });
}

export function trayCorner({ bounds, workArea }: DeskDisplay): ScreenRect {
  const x = workArea.x > bounds.x ? workArea.x : rightOf(workArea);
  const y = workArea.y > bounds.y ? workArea.y : bottomOf(workArea);
  return { x, y, width: 0, height: 0 };
}

function displayHolding(desk: Desk, rect: ScreenRect): DeskDisplay {
  const point = centreOf(rect);
  return (
    desk.displays.find(({ bounds }) => holds(bounds, point)) ??
    desk.displays.find(({ workArea }) => sameRect(workArea, desk.workArea)) ?? {
      bounds: desk.workArea,
      workArea: desk.workArea,
      scaleFactor: 1,
    }
  );
}

function holds(area: ScreenRect, point: ScreenPoint): boolean {
  return (
    point.x >= area.x && point.x < rightOf(area) && point.y >= area.y && point.y < bottomOf(area)
  );
}

function centreOf(rect: ScreenRect): ScreenPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function sameRect(one: ScreenRect, other: ScreenRect): boolean {
  return (
    one.x === other.x &&
    one.y === other.y &&
    one.width === other.width &&
    one.height === other.height
  );
}
