import { axesOf, type Camera } from "./camera.ts";
import { type BlockWorld, cellPitch, type Part } from "./model.ts";

/** How far a town reaches above and below its pivot, in art units. */
export interface Silhouette {
  readonly above: number;
  readonly below: number;
}

/**
 * What a town seen from above really takes of a view's height: every wall, roof, flag and slab as
 * it stands from this camera, without the creatures and the traffic. The extent a view is fitted to
 * is the room any turn could need, which is more than most of them do. The market stands outside
 * the framed town, and counts only when it is asked for.
 */
export function silhouetteOf(world: BlockWorld, camera: Camera, market = false): Silhouette {
  const { s, c, k } = axesOf(camera);
  const { minX, maxX, minZ, maxZ } = world.bounds;
  const middle = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
  let above = 0;
  let below = 0;
  const nearness = (x: number, z: number) => ((x - middle.x) * s + (z - middle.z) * c) * k;
  const reach = (top: number, bottom: number) => {
    above = Math.max(above, -top);
    below = Math.max(below, bottom);
  };
  const add = (part: Part) => {
    if ("sprite" in part) {
      const { x, y, z, top, frames } = part.sprite;
      const at = nearness(x, z) - y + top;
      reach(at, at + Math.max(0, ...frames.map(({ height }) => height)));
      return;
    }
    const { x0, x1, y0, y1, z0, z1 } = part.box;
    const near = [nearness(x0, z0), nearness(x0, z1), nearness(x1, z0), nearness(x1, z1)];
    reach(Math.min(...near) - y1, Math.max(...near) - y0);
  };
  for (const { cx, cz, ground, items } of world.cells) {
    const [x, z] = [cx * cellPitch, cz * cellPitch];
    if (!market && (x < minX || x > maxX || z < minZ || z > maxZ)) continue;
    for (const box of ground) add({ box });
    for (const { parts, crown = [] } of items) {
      parts.forEach(add);
      for (const { part } of crown) add(part);
    }
  }
  return { above, below };
}
