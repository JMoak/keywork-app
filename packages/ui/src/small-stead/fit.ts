import { type ArtOffset, gridOffset, sideMargin, townFit } from "@keywork-app/habitat/block";
import type { StageFit } from "../panes/stead/block/block-world.tsx";
import { smallSteadView } from "./picks.ts";

export interface TownScale {
  readonly scale: number;
  readonly whole: boolean;
}

export function townScale(fit: StageFit): TownScale {
  const { scale, pan } = townFit(fit.extent, fit.width * fit.dpr, fit.height * fit.dpr);
  return { scale, whole: pan === undefined };
}

// How far the view is turned from where it rests, in art units.
export type ViewShift = ArtOffset;

export const atRest: ViewShift = { x: 0, y: 0 };

export interface BandInArt {
  readonly across: number;
  readonly down: number;
}

export function bandInArt(fit: StageFit, scale: number): BandInArt {
  return { across: (fit.width * fit.dpr) / scale, down: (fit.height * fit.dpr) / scale };
}

// Where the view rests, as an offset of the town from the middle of the band: across, the
// middle of the town; down, for a town taller than the band, its lowest place standing a little
// above the foot of the band, so the doors and the creatures before them stand clear of the rows,
// or, before the places are known, the near edge of its ground at the foot. `lowest` is the foot
// of the lowest place, in art units below the middle of the town.
export function restingOffset(fit: StageFit, scale: number, lowest?: number): ArtOffset {
  const { extent } = fit;
  const band = bandInArt(fit, scale);
  if (extent.tall <= band.down)
    return gridOffset({ x: 0, y: Math.max(0, (band.down - extent.tall) / 2 - 1) }, scale);
  const room = smallSteadView.roomBelow;
  const groundAtFoot = band.down / 2 - extent.tall / 2 + extent.slab - smallSteadView.slabShown;
  const y = lowest === undefined ? groundAtFoot : band.down / 2 - room - lowest;
  return gridOffset({ x: 0, y: within(y, downRange(fit, scale)) }, scale);
}

// The offset a shift from rest comes to, kept so the band is full: no sky beside the town where
// there is town to show, no more of its slab than at rest, and no sky above a town taller than
// the band. A town narrower than the band stands in its middle across.
export function offsetFor(fit: StageFit, scale: number, rest: ArtOffset, shift: ViewShift) {
  const band = bandInArt(fit, scale);
  const span = fit.extent.width - (fit.extent.sideMargin ?? sideMargin);
  const spare = Math.max(0, Math.floor(((span - band.across) * scale) / 2) / scale);
  const x = within(rest.x + shift.x, { least: -spare, most: spare });
  if (fit.extent.tall <= band.down) return gridOffset({ x, y: rest.y }, scale);
  const y = within(rest.y + shift.y, { least: rest.y, most: downRange(fit, scale).most });
  return gridOffset({ x, y }, scale);
}

interface Range {
  readonly least: number;
  readonly most: number;
}

function downRange(fit: StageFit, scale: number): Range {
  const { extent } = fit;
  const band = bandInArt(fit, scale);
  const footAtFoot = band.down / 2 - extent.tall / 2;
  return {
    least: footAtFoot + extent.slab - smallSteadView.slabShown,
    most: extent.tall / 2 - band.down / 2,
  };
}

function within(value: number, { least, most }: Range): number {
  return Math.min(most, Math.max(least, value));
}
