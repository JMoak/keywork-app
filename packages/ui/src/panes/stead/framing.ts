import type { Rect } from "../../layout/index.ts";
import type { StageFit, StageFraming } from "./block/block-world.tsx";

// The largest whole scale at which the town fits its room, drawn in the middle of that room
// however large the stage around it is.
export function framedIn(room: Rect): (fit: StageFit) => StageFraming {
  return (fit) => {
    const across = (room.width * fit.dpr) / fit.extent.width;
    const down = (room.height * fit.dpr) / fit.extent.height;
    const scale = Math.max(1, Math.floor(Math.min(across, down)));
    const toArt = fit.dpr / scale;
    return {
      scale,
      offset: {
        x: Math.round((room.x + room.width / 2 - fit.width / 2) * toArt),
        y: Math.round((room.y + room.height / 2 - fit.height / 2) * toArt),
      },
      gliding: false,
    };
  };
}
