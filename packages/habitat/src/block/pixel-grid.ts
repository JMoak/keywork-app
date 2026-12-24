import type { TownExtent } from "./draw-list.ts";

export const figureDensity = 2;
export type CreatureRounding = "down" | "up" | "even";
export const minimumFit = 0.85;
export const croppedFit = 0.7;
export const evenCrop = 1 / 8;
export const sideMargin = 4;

// Occupied views start at two. Down never exceeds a half unit, up never falls
// short of it, and even keeps it exact by stepping the town two pixels at a time.
// A town that fills less than the minimum fit steps up a scale when the step crops only its
// street ends; below the cropped fit it steps up whatever the step crops.
export function pixelGrid(rule: CreatureRounding) {
  const step = rule === "even" ? 2 : 1;
  function wholeScale(scale: number, hasFigures = true): number {
    const floor = hasFigures ? figureDensity : step;
    return Number.isFinite(scale) ? Math.max(floor, Math.floor(scale / step) * step) : floor;
  }

  function figurePixel(scale: number): number {
    const pixels = scale / figureDensity;
    return Math.max(1, rule === "up" ? Math.ceil(pixels) : Math.floor(pixels));
  }

  /** The town at a scale, and how far it reaches past the pane each way, in the pane's pixels. */
  function fitAt(extent: TownExtent, width: number, height: number, scale: number) {
    const across = Math.max(1, extent.width - (extent.sideMargin ?? sideMargin));
    const x = Math.max(0, (across * scale - Math.max(0, Math.round(width))) / 2);
    const y = Math.max(0, (extent.tall * scale - Math.max(0, Math.round(height))) / 2);
    return { scale, pan: x || y ? { x, y } : undefined };
  }

  function townFit(extent: TownExtent, width: number, height: number) {
    const across = Math.max(1, extent.width - (extent.sideMargin ?? sideMargin));
    const w = Math.max(0, Math.round(width));
    const h = Math.max(0, Math.round(height));
    const ideal = Math.min(w / across, h / extent.height);
    const lower = wholeScale(ideal, extent.hasFigures);
    const standsWhole = extent.tall * (lower + step) <= h;
    const stepUp = lower < croppedFit * ideal || (lower < minimumFit * ideal && standsWhole);
    let scale = stepUp ? lower + step : lower;
    if (rule === "down" && scale % 2 && ideal >= (scale + 1) * (1 - evenCrop)) scale++;
    return fitAt(extent, w, h, scale);
  }

  /** The same, but a town that would reach past the pane goes down in scale until it stands whole. */
  function townWhole(extent: TownExtent, width: number, height: number) {
    let fit = townFit(extent, width, height);
    while (fit.pan && wholeScale(fit.scale - step, extent.hasFigures) < fit.scale)
      fit = fitAt(extent, width, height, fit.scale - step);
    return fit;
  }

  function rasterStep(scale: number, width: number, height: number): number {
    if (width * height <= 3_000_000) return 1;
    const pixel = figurePixel(scale);
    return scale % pixel === 0 ? pixel : 1;
  }

  return { figurePixel, wholeScale, townFit, townWhole, rasterStep };
}
