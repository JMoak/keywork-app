// How the town turns from one view to the next: in whole steps, quick at first and settling
// (ease-out), never past where it stops. A quarter turn takes 420 ms in seven steps, a corner's
// eighth 260 ms in four, the eye's rise 260 ms in five. Both windows play it from here: the native
// window asks the reader for the steps ahead.

/** A view's turn (thousandths of a quarter, 0 to 4000 round) and eye (thousandths, 0 to 1000). */
export interface Point {
  readonly turn: number;
  readonly eye: number;
}

/** How long a quarter turn takes, a corner's eighth, and the eye's rise. */
export const glideTimes = { quarter: 420, eighth: 260, eye: 260 } as const;

interface Motion {
  /** How far it goes. */
  readonly by: number;
  readonly ms: number;
  readonly steps: number;
}

function motionsOf(from: Point, to: Point) {
  const turn = shortest(from.turn, to.turn);
  const quarter = Math.abs(turn) > 500;
  return {
    turn: {
      by: turn,
      ms: quarter ? glideTimes.quarter : glideTimes.eighth,
      steps: quarter ? 7 : 4,
    },
    eye: { by: to.eye - from.eye, ms: glideTimes.eye, steps: 5 },
  } satisfies Record<keyof Point, Motion>;
}

// The short way round from one turn to another.
function shortest(from: number, to: number): number {
  return ((((to - from + 2000) % 4000) + 4000) % 4000) - 2000;
}

// The step a motion shows `since` ms in, counted from 1.
function stepOf(motion: Motion, since: number): number {
  return Math.floor((Math.max(0, since) * motion.steps) / motion.ms) + 1;
}

// How far a motion has come: its step, whole, eased out.
function shareOf(motion: Motion, since: number): number {
  const step = Math.min(motion.steps, stepOf(motion, since));
  return 1 - (1 - step / motion.steps) ** 3;
}

/** Where a turn begun `since` ms ago stands. */
export function glideAt(from: Point, to: Point, since: number): Point {
  const { turn, eye } = motionsOf(from, to);
  const turned = Math.round(from.turn + turn.by * shareOf(turn, since));
  return {
    turn: ((turned % 4000) + 4000) % 4000,
    eye: Math.round(from.eye + eye.by * shareOf(eye, since)),
  };
}

/** How long the whole turn takes. */
export function glideMs(from: Point, to: Point): number {
  const moving = Object.values(motionsOf(from, to)).filter((motion) => motion.by !== 0);
  return Math.max(0, ...moving.map((motion) => motion.ms));
}

/** When the turn next shows a new step, `since` ms in; undefined once it has stopped. */
export function nextGlideStep(from: Point, to: Point, since: number): number | undefined {
  const next = Object.values(motionsOf(from, to)).flatMap((motion) => {
    const step = stepOf(motion, since);
    return motion.by !== 0 && step < motion.steps
      ? [Math.ceil((step * motion.ms) / motion.steps)]
      : [];
  });
  return next.length ? Math.min(...next) : undefined;
}
