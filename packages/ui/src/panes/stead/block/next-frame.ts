import {
  type BlockWorld,
  castItems,
  crossingMs,
  deliveriesAt,
  type FacedStand,
  frameIndex,
  type Item,
  moves,
  type Part,
  tickMs,
} from "@keywork-app/habitat/block";

/** How often a figure on the move is drawn: the troupe's stride. */
export const strideMs = 50;

/**
 * How often the ambient art (the mill, the pennants) steps: four times a second while the window
 * is in front, twice while it is behind. A creature's own motion keeps the town's tick.
 */
export const ambientMs = { active: 250, behind: 500 } as const;

/** The ambient art's tick at `now`, and how long each of its frames lasts. */
export function ambientOf(now: number, active: boolean): { tick: number; ms: number } {
  const ms = active ? ambientMs.active : ambientMs.behind;
  return { tick: Math.floor(now / ms), ms };
}

/**
 * When the town drawn at `now` (art tick `tick`) next looks different, from the town alone: the
 * next sprite frame of anything animated, a cue starting or ending, a delivery or hand-off on its
 * way. Undefined when nothing in it will change by itself. Moves given by the troupe or by each
 * creature's life are asked of them.
 */
export function nextDrawnChange(
  world: BlockWorld,
  standing: ReadonlyMap<string, FacedStand>,
  eye: { readonly c: number; readonly s: number },
  now: number,
  tick: number,
  ambient: { readonly tick: number; readonly ms: number } = { tick, ms: tickMs },
): number | undefined {
  let next = Number.POSITIVE_INFINITY;
  const due = (at: number | undefined) => {
    if (at !== undefined && at > now && at < next) next = at;
  };
  if (world.mapFront) return moves(world, now) ? (tick + 1) * tickMs : undefined;
  for (const transfer of world.transfers ?? []) {
    if (transfer.sent > now) due(transfer.sent);
    else if (now < transfer.sent + crossingMs) due(now + strideMs);
  }
  const town = deliveriesAt(world, now);
  for (const walker of town.walkers) {
    if (walker.sent > now) due(walker.sent);
    else due(now + strideMs);
    due(walker.arrives);
    const cue = walker.atDoor.cue;
    if (cue) for (const edge of [cue.putDown, cue.from, cue.until]) due(edge);
  }
  for (const member of town.cast) {
    const cue = member.cue;
    if (cue && cue.index === undefined)
      for (const edge of [cue.putDown, cue.from, cue.until]) due(edge);
  }
  const wind = ambient.tick !== 0 && moves(world, now);
  const scan = (part: Part, creature: boolean) => {
    if (!("sprite" in part)) return;
    const sprite = part.sprite;
    const length = sprite.sequence.length;
    if (length < 2 || !(sprite.wind ? wind : sprite.ambient || creature)) return;
    const art = sprite.wind || sprite.ambient;
    const at = art ? ambient.tick : tick;
    const every = art ? ambient.ms : tickMs;
    const shown = sprite.frames[frameIndex(sprite, at)];
    for (let k = 1; k <= length; k++) {
      if (sprite.frames[frameIndex(sprite, at + k)] !== shown) {
        due((at + k) * every);
        return;
      }
    }
  };
  const items = (list: readonly Item[], creature: boolean) => {
    for (const item of list) {
      for (const part of item.parts) scan(part, creature);
      for (const crowned of item.crown ?? []) scan(crowned.part, creature);
    }
  };
  for (const cell of town.cells) items(cell.items, false);
  // A held cue shows one tick whatever the clock: only its creature's life says when it changes.
  const running = { ...town, cast: town.cast.filter((member) => member.cue?.index === undefined) };
  items(castItems(running, standing, eye, now, tick), true);
  return Number.isFinite(next) ? next : undefined;
}

/** The earliest of several times still to come, or undefined. */
export function earliest(now: number, ...times: (number | undefined)[]): number | undefined {
  let next: number | undefined;
  for (const at of times)
    if (at !== undefined && at > now && (next === undefined || at < next)) next = at;
  return next;
}
