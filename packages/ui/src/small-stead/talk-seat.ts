import type { Rect } from "../layout/index.ts";

export interface LineSeat {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly tail: "below" | "above";
  readonly tailAt: number;
}

export const talkLineLook = {
  height: 30,
  widest: 248,
  margin: 8,
  gap: 9,
  tailInset: 14,
} as const;

// Where the line stands in the town's band: over the creature it is for, its tail pointing down at
// it; under the creature when there is no room above. It keeps inside the band, so in a panel
// that cannot grow it is never cut by the window's edge.
export function seatOfTheLine(
  figure: Rect,
  band: { readonly width: number; readonly height: number },
): LineSeat {
  const { height, widest, margin, gap, tailInset } = talkLineLook;
  const width = Math.max(0, Math.min(widest, band.width - margin * 2));
  const centre = Math.min(Math.max(figure.x + figure.width / 2, margin), band.width - margin);
  const left = Math.min(Math.max(centre - width / 2, margin), band.width - margin - width);
  const above = figure.y - gap - height;
  const fitsAbove = above >= margin;
  const below = Math.min(figure.y + figure.height + gap, band.height - margin - height);
  return {
    left: Math.round(left),
    top: Math.round(fitsAbove ? above : Math.max(margin, below)),
    width: Math.round(width),
    tail: fitsAbove ? "below" : "above",
    tailAt: Math.round(Math.min(Math.max(centre - left, tailInset), width - tailInset)),
  };
}
