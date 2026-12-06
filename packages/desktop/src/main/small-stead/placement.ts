import {
  clampToWorkArea,
  type DisplayLike,
  displayOf,
  moved,
  type Point,
  type Rect,
  restoreBounds,
  type Size,
  settled,
  storedFrom,
} from "../companion/placement.ts";
import type { StoredPosition } from "../companion/preferences.ts";

export type Positions = Readonly<Record<string, StoredPosition>>;

// Where the panel first stands: where he left it on this layout of displays, else on a display
// he left it on before, else at the foot of the right side of the work area under the pointer,
// as the companion first stands.
export function firstPlace(
  positions: Positions,
  displays: readonly DisplayLike[],
  size: Size,
  cursor: Point | undefined,
): Rect {
  return restoreBounds(positions, displays, size, cursor);
}

// A new size keeps the panel's foot where it stands, so a longer list opens upward and the count
// he pressed stays under his pointer; across, it keeps the side of the work area it stands nearer.
// What would leave the work area is brought back onto it.
export function resizedInPlace(bounds: Rect, size: Size, displays: readonly DisplayLike[]): Rect {
  const area = displayOf(bounds, displays).workArea;
  const roomLeft = bounds.x - area.x;
  const roomRight = area.x + area.width - (bounds.x + bounds.width);
  const x = roomLeft < roomRight ? bounds.x : bounds.x + bounds.width - size.width;
  return clampToWorkArea({ x, y: bounds.y + bounds.height - size.height, ...size }, area);
}

// Turned out of the companion, the panel takes its place: it meets the corner of the companion's
// window that is nearest the corner of the work area the companion stands in, and keeps on the
// work area.
export function inThePlaceOf(companion: Rect, size: Size, displays: readonly DisplayLike[]): Rect {
  const area = displayOf(companion, displays).workArea;
  const middle = { x: companion.x + companion.width / 2, y: companion.y + companion.height / 2 };
  const right = middle.x >= area.x + area.width / 2;
  const below = middle.y >= area.y + area.height / 2;
  const x = right ? companion.x + companion.width - size.width : companion.x;
  const y = below ? companion.y + companion.height - size.height : companion.y;
  return clampToWorkArea({ x, y, ...size }, area);
}

export function dragged(bounds: Rect, dx: number, dy: number, displays: readonly DisplayLike[]) {
  const shifted = { ...bounds, x: bounds.x + dx, y: bounds.y + dy };
  return moved(bounds, dx, dy, displayOf(shifted, displays).workArea);
}

// Let go, the panel snaps to the nearest edge of the work area within reach, as the companion
// does, and that is where it is remembered for this layout of displays.
export function letGo(
  bounds: Rect,
  displays: readonly DisplayLike[],
): { readonly bounds: Rect; readonly position: StoredPosition } {
  const snapped = settled(bounds, displayOf(bounds, displays).workArea);
  return { bounds: snapped, position: storedFrom(snapped, displays) };
}

export function sameRect(one: Rect | undefined, other: Rect | undefined): boolean {
  return (
    one !== undefined &&
    other !== undefined &&
    one.x === other.x &&
    one.y === other.y &&
    one.width === other.width &&
    one.height === other.height
  );
}
