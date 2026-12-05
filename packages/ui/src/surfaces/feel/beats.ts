import { pick, type Random } from "@keywork-app/habitat";
import type { ScreenPoint, ScreenRect, SurfaceId } from "../port.ts";
import { type Limits, type Manner, type Pattern, timing, usualLimits } from "./manner.ts";
import type { Signature } from "./signature.ts";

export interface Seated {
  readonly id: SurfaceId;
  readonly seat: ScreenRect;
}

// Windows that start on the same instant are a step; steps a slight gap apart are a group;
// groups are a beat apart.
export type Step = readonly SurfaceId[];

export type Group = readonly Step[];

export interface Beat {
  readonly id: SurfaceId;
  readonly atMs: number;
  readonly group: number;
}

export interface Facing {
  readonly lead?: SurfaceId | undefined;
  readonly comesFrom: ScreenPoint;
  readonly signature: Signature;
}

export interface Taste {
  readonly lead?: SurfaceId | undefined;
  readonly random: Random;
}

export const unevenBeats: readonly (readonly number[])[] = [
  [0.5, 1.5],
  [0.4, 0.4, 2.2],
  [1.6, 0.4],
];

export function groupsIn(
  pattern: Pattern,
  seated: readonly Seated[],
  facing: Facing,
): readonly Group[] {
  if (seated.length === 0) return [];
  switch (pattern) {
    case "by-task":
      return bands(seated, "x").map((task) => [task.map(idOf)]);
    case "in-line":
      return [inReadingOrder(seated).map((pane) => [pane.id])];
    case "together":
      return [[seated.map(idOf)]];
    case "ripple":
      return [outwardFrom(leadAmong(seated, facing), seated, facing).map((pane) => [pane.id])];
    case "sweep":
      return [sweptFrom(seated, facing).map((band) => band.map(idOf))];
  }
}

export function beatsFor(groups: readonly Group[], manner: Manner, taste: Taste): Beat[] {
  const ordered = inTheOrderOf(manner, groups, taste);
  const rhythm =
    manner.order === "from-the-middle" ? (pick(taste.random, unevenBeats) ?? [1]) : [1];
  const beatMs = ordered.aheadMs ?? timing.beatMs * manner.gaps;
  return ordered.groups.flatMap((group, at) => {
    const offsets = stepOffsets(group.length, manner, rhythm);
    return group.flatMap((step, turn) =>
      step.map((id) => ({ id, atMs: Math.round(at * beatMs + (offsets[turn] ?? 0)), group: at })),
    );
  });
}

export function fittedWithin(
  beats: readonly Beat[],
  lastsMs: (id: SurfaceId) => number,
  { withinMs, leastSqueeze, leastBeatMs }: Limits = usualLimits,
): Beat[] {
  const roomBefore = (beat: Beat): number => Math.max(0, withinMs - lastsMs(beat.id));
  const squeezes = beats
    .filter((beat) => beat.atMs > 0)
    .map((beat) => roomBefore(beat) / beat.atMs);
  const squeeze = Math.max(leastSqueeze, Math.min(1, ...squeezes));
  const squeezed = beats.map((beat) => ({ ...beat, atMs: Math.floor(beat.atMs * squeeze) }));
  return leastBeatMs > 0 ? withGroupsApart(squeezed, leastBeatMs) : squeezed;
}

export function reversed(beats: readonly Beat[], lead?: SurfaceId): Beat[] {
  const last = Math.max(0, ...beats.map((beat) => beat.atMs));
  return beats.map((beat) => ({ ...beat, atMs: beat.id === lead ? last : last - beat.atMs }));
}

function withGroupsApart(beats: readonly Beat[], leastBeatMs: number): Beat[] {
  const startOf = (group: number): number =>
    Math.min(...beats.filter((beat) => beat.group === group).map((beat) => beat.atMs));
  const inOrder = [...new Set(beats.map((beat) => beat.group))].toSorted(
    (one, other) => startOf(one) - startOf(other),
  );
  const later = new Map<number, number>();
  let earliest = 0;
  for (const group of inOrder) {
    const begins = Math.max(startOf(group), earliest);
    later.set(group, begins - startOf(group));
    earliest = begins + leastBeatMs;
  }
  return beats.map((beat) => ({ ...beat, atMs: beat.atMs + (later.get(beat.group) ?? 0) }));
}

export function fromTheMiddle(count: number): number[] {
  const middle = Math.floor((count - 1) / 2);
  return Array.from(
    { length: count },
    (_, turn) => middle + (turn % 2 === 1 ? 1 : -1) * Math.ceil(turn / 2),
  );
}

interface Ordered {
  readonly groups: readonly Group[];
  readonly aheadMs?: number;
}

function inTheOrderOf(manner: Manner, groups: readonly Group[], { lead }: Taste): Ordered {
  switch (manner.order) {
    case "as-given":
      return { groups };
    case "one-by-one":
      return { groups: groups.map((group) => group.flat().map((id) => [id])) };
    case "from-the-middle":
      return { groups: groups.map(outwardFromItsMiddle) };
    case "at-once":
      return allAtOnce(groups.flat(2), lead, manner.leadAheadMs);
  }
}

function outwardFromItsMiddle(group: Group): Group {
  return fromTheMiddle(group.length).flatMap((at) => {
    const step = group[at];
    return step === undefined ? [] : [step];
  });
}

function allAtOnce(
  everyone: readonly SurfaceId[],
  lead: SurfaceId | undefined,
  aheadMs: number,
): Ordered {
  const led = lead !== undefined && aheadMs > 0 && everyone.includes(lead);
  const rest = everyone.filter((id) => id !== lead);
  if (!led || rest.length === 0) return { groups: [[everyone]] };
  return { groups: [[[lead]], [rest]], aheadMs };
}

function stepOffsets(steps: number, manner: Manner, rhythm: readonly number[]): number[] {
  if (steps < 2) return [0];
  const { apartMs, startedWithinMs } = timing;
  const even = Math.min(apartMs, startedWithinMs / (steps - 1));
  const gap = Math.min(apartMs, even * manner.gaps);
  const strongest = Math.max(...rhythm);
  let elapsed = 0;
  return Array.from({ length: steps }, (_, turn) => {
    if (turn > 0) elapsed += (gap * (rhythm[(turn - 1) % rhythm.length] ?? 1)) / strongest;
    return elapsed;
  });
}

function leadAmong(seated: readonly Seated[], { lead }: Facing): Seated {
  const named = seated.find((pane) => pane.id === lead);
  const largest = seated.toSorted((one, other) => roomOf(other.seat) - roomOf(one.seat))[0];
  return named ?? largest ?? (seated[0] as Seated);
}

function outwardFrom(lead: Seated, seated: readonly Seated[], { signature }: Facing): Seated[] {
  const from = centreOf(lead.seat);
  const reach = (pane: Seated): number => Math.round(distance(from, centreOf(pane.seat)));
  const around = (pane: Seated): number => signature.turn * bearing(from, centreOf(pane.seat));
  return seated.toSorted(
    (one, other) =>
      Number(other.id === lead.id) - Number(one.id === lead.id) ||
      reach(one) - reach(other) ||
      around(one) - around(other),
  );
}

function sweptFrom(seated: readonly Seated[], { comesFrom, signature }: Facing): Seated[][] {
  const middle = centreOf(boundsOf(seated.map((pane) => pane.seat)));
  const across = middle.x - comesFrom.x;
  const down = middle.y - comesFrom.y;
  if (Math.abs(down) > Math.abs(across)) {
    const rows = bands(seated, "y");
    return down > 0 ? rows : rows.toReversed();
  }
  const columns = bands(seated, "x");
  const rightward = across === 0 ? signature.turn === 1 : across > 0;
  return rightward ? columns : columns.toReversed();
}

function bands(seated: readonly Seated[], along: "x" | "y"): Seated[][] {
  const startOf = ({ seat }: Seated): number => (along === "x" ? seat.x : seat.y);
  const spanOf = ({ seat }: Seated): number => (along === "x" ? seat.width : seat.height);
  const banded: Seated[][] = [];
  for (const pane of seated.toSorted((one, other) => startOf(one) - startOf(other))) {
    const band = banded.at(-1);
    const first = band?.[0];
    if (
      band !== undefined &&
      first !== undefined &&
      startOf(pane) < startOf(first) + spanOf(first) / 2
    )
      band.push(pane);
    else banded.push([pane]);
  }
  return banded.map((band) => inReadingOrder(band));
}

function inReadingOrder(seated: readonly Seated[]): Seated[] {
  return seated.toSorted((one, other) => one.seat.y - other.seat.y || one.seat.x - other.seat.x);
}

function boundsOf(rects: readonly ScreenRect[]): ScreenRect {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function bearing(from: ScreenPoint, to: ScreenPoint): number {
  const clockwiseFromUp = Math.atan2(to.x - from.x, from.y - to.y);
  return clockwiseFromUp < 0 ? clockwiseFromUp + 2 * Math.PI : clockwiseFromUp;
}

function distance(from: ScreenPoint, to: ScreenPoint): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function centreOf(rect: ScreenRect): ScreenPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function roomOf(rect: ScreenRect): number {
  return rect.width * rect.height;
}

function idOf(pane: Seated): SurfaceId {
  return pane.id;
}
