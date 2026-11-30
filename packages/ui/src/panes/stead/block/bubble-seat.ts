import type { Rect } from "../../../layout/index.ts";

export const clearOfTheFigurePx = 4;

export interface Seated {
  readonly widthPx: number;
  readonly roomPx: number;
}

export interface Seat {
  readonly style: Record<string, string>;
  readonly "data-clear"?: "above" | "below";
}

export function seatClearOf(
  figure: Rect | undefined,
  stage: { readonly width: number; readonly height: number } | undefined,
  porch: Rect | undefined,
  { widthPx, roomPx }: Seated,
  town: readonly Rect[] = [],
  measuredPx = 0,
): Seat {
  if (figure === undefined || stage === undefined) return { style: seatAbove(porch, widthPx) };
  const middle = figure.x + figure.width / 2 - widthPx / 2;
  const left = Math.round(Math.max(0, Math.min(middle, stage.width - widthPx)));
  const above = Math.max(0, figure.y - clearOfTheFigurePx);
  const under = figure.y + figure.height + clearOfTheFigurePx;
  const below = Math.max(0, stage.height - under);
  const spot = leastHiddenSpot(
    { left, width: widthPx, height: Math.max(roomPx, measuredPx) },
    { above, under, floor: stage.height },
    town,
  );
  const sitsAbove = spot === undefined ? above >= roomPx || above >= below : spot.side === "above";
  const [top, height] =
    spot === undefined
      ? sitsAbove
        ? [0, above]
        : [under, below]
      : spot.side === "above"
        ? [0, spot.edge]
        : [spot.edge, stage.height - spot.edge];
  return {
    style: { left: `${left}px`, top: `${top}px`, height: `${height}px`, width: `${widthPx}px` },
    "data-clear": sitsAbove ? "above" : "below",
  };
}

interface Spot {
  readonly side: "above" | "below";
  readonly edge: number;
  readonly hidden: number;
  readonly distance: number;
}

const spotStepPx = 2;

function leastHiddenSpot(
  box: { readonly left: number; readonly width: number; readonly height: number },
  room: { readonly above: number; readonly under: number; readonly floor: number },
  town: readonly Rect[],
): Spot | undefined {
  const hiddenAt = (top: number): number =>
    town.reduce(
      (sum, rect) =>
        sum + overlapOf({ x: box.left, y: top, width: box.width, height: box.height }, rect),
      0,
    );
  const spots: Spot[] = [];
  for (let edge = room.above; edge - box.height >= 0; edge -= spotStepPx) {
    spots.push({
      side: "above",
      edge,
      hidden: hiddenAt(edge - box.height),
      distance: room.above - edge,
    });
  }
  for (let edge = room.under; edge + box.height <= room.floor; edge += spotStepPx) {
    spots.push({ side: "below", edge, hidden: hiddenAt(edge), distance: edge - room.under });
  }
  return spots.sort((one, other) => one.hidden - other.hidden || one.distance - other.distance)[0];
}

function overlapOf(one: Rect, other: Rect): number {
  const width = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x);
  const height = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function seatAbove(porch: Rect | undefined, widthPx: number): Record<string, string> {
  if (porch === undefined) return { left: "8px", top: "8px", width: `${widthPx}px` };
  const left = Math.max(0, porch.x + porch.width / 2 - widthPx / 2);
  return {
    left: `${Math.round(left)}px`,
    top: "0px",
    height: `${Math.max(0, porch.y - 4)}px`,
    width: `${widthPx}px`,
  };
}
