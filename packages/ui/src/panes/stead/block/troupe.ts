import {
  aspects,
  type BlockWorld,
  type Camera,
  type CastMember,
  critterOf,
  deliveriesAt,
  eighthTurn,
  type FacedStand,
  type Heading,
  headingAtRest,
  headingOnPath,
  journey,
  type Manner,
  mannerOf,
  type Plot,
  type Point,
  pathLength,
  pauseBeforeStrolling,
  pointAlong,
  standingFor,
  turnsToDawdle,
} from "@keywork-app/habitat/block";

export interface Troupe {
  town(world: BlockWorld, now: number, reduced: boolean): BlockWorld;
  standing(
    town: BlockWorld,
    rest: Camera,
    now: number,
    reduced: boolean,
    scale?: number,
  ): ReadonlyMap<string, FacedStand>;
  nextStepAt(now: number): number | undefined;
}

export const stepMs = 50;
export const strideLength = 4;
export const dawdleMs = 55;
export const dawdles = turnsToDawdle;
export const eighthMs = 70;
export const clearOfTheWall = 2;

export function createTroupe(): Troupe {
  const tracks = new Map<string, Track>();
  let previousScale: number | undefined;
  return {
    town: (world, now, reduced) => deliveriesAt(world, reduced ? undefined : now),
    standing: (world, rest, now, reduced, scale) => {
      const resized = previousScale !== scale;
      previousScale = scale;
      const wanted = standingFor(world, rest, scale);
      const standing = new Map<string, FacedStand>();
      for (const member of world.cast) {
        const spot = wanted.get(member.slug);
        if (spot === undefined) continue;
        const to = reduced ? spot : nearerItsWork(member, spot);
        const prior = tracks.get(member.slug);
        const snap = resized && !walking(prior, now) && prior?.plot === member.stands;
        const track = headedFor(prior, member, to, now, reduced || snap);
        tracks.set(member.slug, track);
        standing.set(member.slug, reduced ? track.to : standAt(track, member, now));
      }
      for (const slug of tracks.keys()) if (!standing.has(slug)) tracks.delete(slug);
      return standing;
    },
    nextStepAt: (now) => {
      let next = Infinity;
      for (const track of tracks.values()) {
        if (track.turning) next = Math.min(next, track.turnedAt + eighthMs);
        if (!track.walk || !walking(track, now)) continue;
        const start = track.walk.startsAt;
        const steps = Math.floor(Math.max(0, now - start) / stepMs);
        next = Math.min(next, start + (steps + 1) * stepMs);
      }
      return Number.isFinite(next) ? next : undefined;
    },
  };
}

export function paceOf(member: Pick<CastMember, "order" | "still">): number {
  return member.still ? 2 : 3 + (member.order % 2);
}

export function travelledBy(gait: readonly number[], steps: number): number {
  const stride = gait.reduce((sum, step) => sum + step, 0);
  const begun = gait.slice(0, steps % gait.length).reduce((sum, step) => sum + step, 0);
  return Math.floor(steps / gait.length) * stride + begun;
}

interface Walk {
  readonly path: readonly Point[];
  readonly length: number;
  readonly startsAt: number;
  readonly gait: readonly number[];
  readonly bounces: boolean;
}

interface Track {
  readonly to: Point;
  readonly plot: Plot;
  walk: Walk | undefined;
  facing: number | undefined;
  turnedAt: number;
  turning: boolean;
}

function headedFor(
  track: Track | undefined,
  member: CastMember,
  to: Point,
  now: number,
  reduced: boolean,
): Track {
  const fresh = { to, plot: member.stands, walk: undefined, turnedAt: now, turning: false };
  if (track === undefined || reduced) return { ...fresh, facing: undefined };
  if (track.to.x === to.x && track.to.z === to.z) return track;
  const manner = mannerOf(critterOf(member.parts)?.temperament);
  const path = journey(member, track.plot, placeAt(track, now), to);
  return {
    ...fresh,
    facing: track.facing,
    turnedAt: track.turnedAt,
    walk: {
      path,
      length: pathLength(path),
      startsAt:
        now +
        (walking(track, now)
          ? 0
          : manner.dawdle(turnOf(member.order)) * dawdleMs + pauseBeforeStrolling(member)),
      gait: gaitOf(member, manner),
      bounces: manner.bounces,
    },
  };
}

function standAt(track: Track, member: CastMember, now: number): FacedStand {
  const walk = track.walk;
  const travelled = walk === undefined ? 0 : travelledAt(walk, now);
  // A walk is kept once it is over: a picture drawn ahead may have been asked for first, and an
  // earlier moment still finds the creature on its way.
  if (walk === undefined || travelled >= walk.length)
    return { ...track.to, heading: turnedToward(track, headingAtRest(member, track.to), now) };
  const along = headingOnPath(walk.path, travelled) ?? headingAtRest(member, track.to);
  return {
    ...pointAlong(walk.path, travelled),
    stride: walk.bounces ? Math.floor(travelled / strideLength) : 0,
    heading: turnedToward(track, along, now),
  };
}

/** Whether the creature is on its way at `now`, or waiting to set off. */
function walking(track: Track | undefined, now: number): boolean {
  const walk = track?.walk;
  return walk !== undefined && travelledAt(walk, now) < walk.length;
}

function placeAt(track: Track, now: number): Point {
  const walk = track.walk;
  if (walk === undefined) return track.to;
  const travelled = travelledAt(walk, now);
  return travelled >= walk.length ? track.to : pointAlong(walk.path, travelled);
}

function travelledAt(walk: Walk, now: number): number {
  return travelledBy(walk.gait, Math.floor(Math.max(0, now - walk.startsAt) / stepMs));
}

function turnedToward(track: Track, wanted: Heading, now: number): Heading {
  const goal = eighthOf(wanted);
  const facing = track.facing ?? goal;
  const away = ((goal - facing + aspects.length * 1.5) % aspects.length) - aspects.length / 2;
  // A picture drawn ahead may have been asked for before this moment: a turn never runs backwards,
  // so an earlier moment shows the creature as far round as it has already been drawn.
  const steps = Math.min(Math.abs(away), Math.floor(Math.max(0, now - track.turnedAt) / eighthMs));
  track.facing = wrapped(facing + Math.sign(away) * steps);
  track.turning = track.facing !== goal;
  if (steps > 0 || !track.turning) track.turnedAt = now;
  return track.facing * eighthTurn;
}

function eighthOf(heading: Heading): number {
  return wrapped(Math.round(heading / eighthTurn));
}

function wrapped(eighths: number): number {
  return ((eighths % aspects.length) + aspects.length) % aspects.length;
}

function gaitOf(member: CastMember, manner: Manner): readonly number[] {
  return member.still || manner.gait === undefined ? [paceOf(member)] : manner.gait;
}

function turnOf(order: number): number {
  return (order * 5) % dawdles;
}

function nearerItsWork(member: CastMember, spot: Point): Point {
  const critter = critterOf(member.parts);
  const nearer = critter?.doing === "work" ? mannerOf(critter.temperament).nearer : 0;
  if (nearer === 0) return spot;
  const { ground } = member.stands;
  const drawnIn = (at: number, low: number, high: number): number => {
    const gap = Math.min(high, Math.max(low, at)) - at;
    return at + Math.sign(gap) * Math.max(0, Math.min(nearer, Math.abs(gap) - clearOfTheWall));
  };
  return { x: drawnIn(spot.x, ground.x0, ground.x1), z: drawnIn(spot.z, ground.z0, ground.z1) };
}
