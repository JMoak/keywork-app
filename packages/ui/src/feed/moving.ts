import type { Spring } from "../surfaces/port.ts";

export type Ease = (share: number) => number;

// One value of something drawn that moves by a spring, by a timed curve, or at once. A spring is
// the feel's own, a duration and a bounce, and keeps the speed the value has when it is given a
// new place to go, so one motion can be cut short by the next.
export interface Moving {
  value: number;
  velocity: number;
  target: number;
  readonly grain: number;
  way: Way;
}

type Way =
  | { readonly by: "rest" }
  | { readonly by: "spring"; readonly stiffness: number; readonly damping: number }
  | {
      readonly by: "curve";
      readonly from: number;
      readonly since: number;
      readonly lastsMs: number;
      readonly ease: Ease;
    };

export const pixels = 0.05;
export const shares = 0.001;

export const linear: Ease = (share) => share;
export const easeOut: Ease = (share) => 1 - (1 - share) ** 3;
export const easeIn: Ease = (share) => share ** 3;

export function movingAt(value: number, grain: number = shares): Moving {
  return { value, velocity: 0, target: value, grain, way: resting };
}

export function jumpTo(moving: Moving, value: number): void {
  moving.value = value;
  moving.target = value;
  moving.velocity = 0;
  moving.way = resting;
}

export function springTo(moving: Moving, target: number, spring: Spring): void {
  const turn = (2 * Math.PI) / Math.max(1, spring.durationMs);
  moving.target = target;
  moving.way = { by: "spring", stiffness: turn ** 2, damping: 2 * turn * (1 - spring.bounce) };
}

export function easeTo(
  moving: Moving,
  target: number,
  lastsMs: number,
  now: number,
  ease: Ease = linear,
): void {
  moving.target = target;
  moving.velocity = 0;
  moving.way = { by: "curve", from: moving.value, since: now, lastsMs: Math.max(1, lastsMs), ease };
}

export function isMoving(moving: Moving): boolean {
  return moving.way.by !== "rest";
}

export function stepTo(moving: Moving, now: number, elapsedMs: number): void {
  const way = moving.way;
  if (way.by === "spring") stepSpring(moving, way.stiffness, way.damping, elapsedMs);
  else if (way.by === "curve") {
    const share = (now - way.since) / way.lastsMs;
    if (share >= 1) jumpTo(moving, moving.target);
    else moving.value = way.from + (moving.target - way.from) * way.ease(Math.max(0, share));
  }
}

const resting: Way = { by: "rest" };
const longestStepMs = 1;

function stepSpring(moving: Moving, stiffness: number, damping: number, elapsedMs: number): void {
  const steps = Math.max(1, Math.ceil(elapsedMs / longestStepMs));
  const step = elapsedMs / steps;
  for (let at = 0; at < steps; at += 1) {
    const pull = -stiffness * (moving.value - moving.target) - damping * moving.velocity;
    moving.velocity += pull * step;
    moving.value += moving.velocity * step;
  }
  const near = Math.abs(moving.value - moving.target) < moving.grain;
  const slow = Math.abs(moving.velocity) * 100 < moving.grain;
  if (near && slow) jumpTo(moving, moving.target);
}
