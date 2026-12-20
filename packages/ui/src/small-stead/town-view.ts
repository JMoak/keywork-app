import type { ArtOffset } from "@keywork-app/habitat/block";
import { type Accessor, createMemo, createSignal } from "solid-js";
import type { Rect } from "../layout/index.ts";
import type { StageFit, StageFraming } from "../panes/stead/block/block-world.tsx";
import { streetStrip } from "../panes/stead/framing.ts";
import { reducedMotionActive } from "../panes/stead/painter.ts";
import { atRest, bandInArt, offsetFor, restingOffset, townScale, type ViewShift } from "./fit.ts";
import { smallSteadView } from "./picks.ts";

export interface TownView {
  readonly framing: Accessor<(fit: StageFit) => StageFraming>;
  // Brings a rect of the stage into view, gliding there for `ms`; false when it was in view.
  show(rect: Rect, ms: number): boolean;
  // Asks for the town to be drawn again where the places it last drew move where it rests.
  settle(): void;
}

export interface TownViewSeams {
  // Where the town's places stand on the stage, as last drawn.
  places(): readonly Rect[];
  now?(): number;
}

interface Drawn {
  readonly fit: StageFit;
  readonly scale: number;
  readonly rest: ArtOffset;
  readonly offset: ArtOffset;
}

interface Glide {
  readonly from: ViewShift;
  readonly to: ViewShift;
  readonly startedAt: number;
  readonly ms: number;
}

// The panel's view of its town: drawn at the panel's scale, resting on its lowest places, and
// gliding across or down to bring a place into view.
export function createTownView(seams: TownViewSeams): TownView {
  const clock = seams.now ?? (() => performance.now());
  let resting: ViewShift = atRest;
  let glide: Glide | undefined;
  let drawn: Drawn | undefined;
  const [moves, setMoves] = createSignal(0);

  const shiftAt = (now: number): ViewShift => {
    if (glide === undefined) return resting;
    const along = (now - glide.startedAt) / glide.ms;
    if (along >= 1) {
      resting = glide.to;
      glide = undefined;
      return resting;
    }
    const eased = 0.5 - Math.cos(Math.PI * along) / 2;
    return {
      x: glide.from.x + (glide.to.x - glide.from.x) * eased,
      y: glide.from.y + (glide.to.y - glide.from.y) * eased,
    };
  };

  // The foot of the lowest place, below the middle of the town, read from the last drawing.
  const lowestPlace = (): number | undefined => {
    const places = seams.places();
    if (drawn === undefined || places.length === 0) return undefined;
    const cssPerArt = drawn.scale / drawn.fit.dpr;
    const foot = Math.max(...places.map((place) => (place.y + place.height) / cssPerArt));
    return foot - drawn.offset.y - bandInArt(drawn.fit, drawn.scale).down / 2;
  };

  const frame = (stage: StageFit): StageFraming => {
    const fit = streetStrip(stage);
    const { scale } = townScale(fit);
    const rest = restingOffset(fit, scale, lowestPlace());
    const offset = offsetFor(fit, scale, rest, shiftAt(clock()));
    drawn = { fit, scale, rest, offset };
    return { scale, slab: fit.extent.slab, offset, gliding: glide !== undefined };
  };

  const shiftShowing = (rect: Rect): ViewShift | undefined => {
    if (drawn === undefined) return undefined;
    const { fit, scale, rest, offset } = drawn;
    const cssPerArt = scale / fit.dpr;
    const band = bandInArt(fit, scale);
    const room = smallSteadView.roomAtTheEdge;
    const now = { x: offset.x - rest.x, y: offset.y - rest.y };
    const inViewAcross = rect.x >= room && rect.x + rect.width <= fit.width - room;
    const middle = (rect.x + rect.width / 2) / cssPerArt;
    const x = inViewAcross ? now.x : now.x - (middle - band.across / 2);
    const topAtRest = rect.y / cssPerArt - now.y;
    const y = Math.max(0, room / cssPerArt - topAtRest);
    const reached = offsetFor(fit, scale, rest, { x, y });
    const wanted = { x: reached.x - rest.x, y: reached.y - rest.y };
    const still = Math.abs(wanted.x - now.x) < 0.5 && Math.abs(wanted.y - now.y) < 0.5;
    return still ? undefined : wanted;
  };

  const show = (rect: Rect, ms: number): boolean => {
    const target = shiftShowing(rect);
    if (target === undefined) return false;
    const now = clock();
    const from = shiftAt(now);
    if (ms <= 0 || reducedMotionActive()) {
      resting = target;
      glide = undefined;
    } else glide = { from, to: target, startedAt: now, ms };
    setMoves((count) => count + 1);
    return true;
  };

  const settle = (): void => {
    if (drawn === undefined) return;
    const { fit, scale } = drawn;
    if (Math.abs(restingOffset(fit, scale, lowestPlace()).y - drawn.rest.y) >= 0.5)
      setMoves((count) => count + 1);
  };

  const framing = createMemo(
    () => {
      moves();
      return frame;
    },
    frame,
    { equals: false },
  );
  return { framing, show, settle };
}
