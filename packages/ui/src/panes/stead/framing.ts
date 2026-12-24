import { gridOffset, rasterStep, townFit } from "@keywork-app/habitat/block";
import type { Rect } from "../../layout/index.ts";
import type { StageFit, StageFraming } from "./block/block-world.tsx";

export const stripDepth = 18;

export const handHeight = 34 + 22;

export function pictureRoom(room: Rect, reserved: number): Rect {
  return { ...room, height: Math.max(0, room.height + reserved - handHeight) };
}

export function frontFraming(room: Rect, narrowBelow: number, onFoot: (y: number) => void) {
  const full = framedIn(room);
  const strip = framedIn(room, true);
  return (fit: StageFit): StageFraming => {
    const frame = (fit.width < narrowBelow ? strip : full)(fit);
    const tall = fit.extent.tall - fit.extent.slab + (frame.slab ?? fit.extent.slab);
    const foot = fit.height / 2 + ((frame.offset.y + tall / 2) * frame.scale) / fit.dpr;
    onFoot(Math.min(room.y + room.height, Math.ceil(foot) + 4));
    return frame;
  };
}

export function streetStrip(fit: StageFit): StageFit {
  const { extent } = fit;
  if (!extent.street || extent.slab <= stripDepth) return fit;
  const trim = extent.slab - stripDepth;
  return {
    ...fit,
    extent: { ...extent, slab: stripDepth, height: extent.height - trim, tall: extent.tall - trim },
  };
}

// A strip keeps as much of the island's underside as the room holds at the strip's scale, so a
// short room shows a shallower island and not a plank.
function deepened(extent: StageFit["extent"], full: number, roomHeight: number) {
  const room = Math.floor(roomHeight - extent.height) + extent.slab;
  const slab = Math.max(extent.slab, Math.min(full, room));
  const grown = slab - extent.slab;
  return { ...extent, slab, height: extent.height + grown, tall: extent.tall + grown };
}

export function framedIn(
  room: Rect,
  narrow = false,
  fitTown: typeof townFit = townFit,
): (fit: StageFit) => StageFraming {
  return (fit) => {
    const shallow = room.width / room.height >= 1.95;
    const strip = fit.extent.street && (narrow || shallow);
    const trimmed = strip ? streetStrip(fit).extent : fit.extent;
    const { scale, pan } = fitTown(trimmed, room.width * fit.dpr, room.height * fit.dpr);
    const toArt = fit.dpr / scale;
    const roomHeight = room.height * toArt;
    const extent = strip ? deepened(trimmed, fit.extent.slab, roomHeight) : trimmed;
    const { height, slab, tall } = extent;
    const spare = Math.max(0, roomHeight - height);
    const centredFoot = (roomHeight + tall) / 2;
    const foot = strip ? roomHeight : roomHeight * 0.8;
    const shift = Math.min(spare / 2, Math.max(-spare / 2, foot - centredFoot));
    return {
      scale,
      step: rasterStep(scale, room.width * fit.dpr, room.height * fit.dpr),
      pan,
      slab,
      offset: gridOffset(
        {
          x: (room.x + room.width / 2 - fit.width / 2) * toArt,
          y: (room.y + room.height / 2 - fit.height / 2) * toArt + (fit.extent.street ? shift : 0),
        },
        scale,
      ),
      gliding: false,
    };
  };
}
