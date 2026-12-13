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

export function nativeFeedBounds(panel: Rect, area: Rect, scaleFactor: number): Rect | undefined {
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 0 || !overlap(panel, area)) return;
  const left = panel.x - area.x;
  const right = area.x + area.width - panel.x - panel.width;
  const above = panel.y - area.y;
  const below = area.y + area.height - panel.y - panel.height;

  const across = Math.floor(Math.min(Math.max(left, right) / 14, area.height / 9));
  const down = Math.floor(Math.min(area.width / 14, Math.max(above, below) / 9));
  const ideal = Math.max(40, Math.min(80, Math.round(40 * scaleFactor)));
  const unit = Math.min(ideal, Math.max(across, down));
  if (unit < 40) return;

  const width = 14 * unit;
  const height = 9 * unit;
  const gap = Math.round((12 * unit) / 40);
  let x = left > right ? panel.x + panel.width - width : panel.x;
  let y = above > below ? panel.y + panel.height - height : panel.y;
  if (across >= unit) {
    x = left > right ? panel.x - gap - width : panel.x + panel.width + gap;
  } else {
    y = above > below ? panel.y - gap - height : panel.y + panel.height + gap;
  }
  const bounds = clampToWorkArea({ x, y, width, height }, area);
  return validFeedBounds(bounds) && !overlap(bounds, panel) ? bounds : undefined;
}

export function nativeResultBounds(panel: Rect, feed: Rect, area: Rect): Rect | undefined {
  if (
    !validFeedBounds(feed) ||
    !sameRect(feed, clampToWorkArea(feed, area)) ||
    overlap(feed, panel)
  )
    return;
  for (let unit = feed.width / 14; unit >= 40; unit--) {
    const width = unit * 14;
    const height = unit * 9;
    for (const gap of [Math.round((12 * unit) / 40), 0]) {
      const xs = [
        feed.x,
        feed.x - width - gap,
        feed.x + feed.width + gap,
        panel.x - width - gap,
        panel.x + panel.width + gap,
      ];
      const ys = [
        feed.y,
        feed.y - height - gap,
        feed.y + feed.height + gap,
        panel.y - height - gap,
        panel.y + panel.height + gap,
      ];
      for (const y of ys) {
        for (const x of xs) {
          const bounds = clampToWorkArea({ x, y, width, height }, area);
          if (validFeedBounds(bounds) && !overlap(bounds, panel) && !overlap(bounds, feed))
            return bounds;
        }
      }
    }
  }
  return feed;
}

export function validFeedBounds({ x, y, width, height }: Rect): boolean {
  const unit = width / 14;
  return (
    Number.isInteger(x) &&
    Math.abs(x) <= 1_000_000 &&
    Number.isInteger(y) &&
    Math.abs(y) <= 1_000_000 &&
    Number.isInteger(unit) &&
    unit >= 40 &&
    unit <= 80 &&
    height === unit * 9
  );
}

export function roomForBoth(panel: Rect, feed: Rect, displays: readonly DisplayLike[]): boolean {
  return (
    displays.length > 0 &&
    !overlap(panel, feed) &&
    displayOf(panel, displays).id === displayOf(feed, displays).id
  );
}

function overlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
