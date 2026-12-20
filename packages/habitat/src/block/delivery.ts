import type { BlockWorld, Walker } from "./model.ts";
import { tickMs } from "./model.ts";

export const settingDownMs = 1000;
export const celebrationMs = 3000;

export function deliveryTick(walker: Walker, now: number): number {
  return Math.max(0, Math.floor((now - walker.sent) / tickMs));
}

export function deliveriesAt(world: BlockWorld, now?: number): BlockWorld {
  if (!world.walkers.length) return world;
  const arrived = world.walkers.filter((walker) => now === undefined || now >= walker.arrives);
  if (!arrived.length) return world;
  const prior = resting.get(world);
  if (prior?.count === arrived.length) return prior.world;
  const settled = {
    ...world,
    walkers: world.walkers.filter((walker) => !arrived.includes(walker)),
    cast: [...world.cast, ...arrived.map((walker) => walker.atDoor)].sort(
      (a, b) => a.order - b.order,
    ),
  };
  resting.set(world, { count: arrived.length, world: settled });
  return settled;
}

const resting = new WeakMap<BlockWorld, { count: number; world: BlockWorld }>();
