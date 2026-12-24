import type { ArtOffset, DrawList } from "@keywork-app/habitat/block";
import { strideMs } from "./next-frame.ts";

/** A figure's step on screen past this many view pixels is a jump, not a stride. */
export const popStep = 16;
/** Further than this is a new place, not a step: it is not eased. */
const farStep = 80;
/** A jump is spread over strides of at most half a stride's reach each. */
export const easeReach = popStep / 2;
/** Only consecutive frames of a walk are compared. */
const gapMs = 2 * strideMs;

interface Ease {
  readonly at: number;
  readonly dx: number;
  readonly dy: number;
  /** How many strides the jump is shared over. */
  readonly parts: number;
}

/**
 * Where the town's projection throws a walking figure further than a stride in one frame (the step
 * up to a porch, a delivery set down at its door), the figure is drawn part of the way back and
 * brought on in equal shares of at most half a stride, one each stride, so no frame moves it more
 * than a stride. Ordinary steps are left as drawn.
 */
export function createPacing() {
  let last: { key: string; at: number; feet: Map<string, readonly [number, number]> } | undefined;
  const eases = new Map<string, Ease>();
  return {
    at(
      list: DrawList,
      key: string,
      now: number,
    ): { offsets: Map<string, ArtOffset>; next: number | undefined } {
      const feet = feetOf(list);
      // A picture drawn ahead may have been asked for first: an earlier moment keeps the eases
      // begun by then and starts none.
      const earlier = last !== undefined && last.key === key && now < last.at;
      const fresh = last !== undefined && last.key === key && now - last.at <= gapMs;
      if (earlier) {
        for (const [slug, ease] of eases) if (ease.at > now) eases.delete(slug);
      } else if (!fresh || !last) eases.clear();
      else
        for (const [slug, [x, y]] of feet) {
          const before = last.feet.get(slug);
          if (!before) continue;
          const dx = before[0] - x;
          const dy = before[1] - y;
          const far = Math.hypot(dx, dy);
          if (far > popStep && far <= farStep)
            eases.set(slug, { at: now, dx, dy, parts: Math.max(2, Math.ceil(far / easeReach)) });
        }
      if (!last || last.at !== now || last.key !== key) last = { key, at: now, feet };
      const offsets = new Map<string, ArtOffset>();
      let next: number | undefined;
      for (const [slug, ease] of eases) {
        const since = now - ease.at;
        const strides = Math.floor(since / strideMs);
        if (!feet.has(slug)) {
          eases.delete(slug);
          continue;
        }
        // An ease that is over is kept until a new one or a break replaces it: an earlier moment
        // asked again still finds it.
        if (strides >= ease.parts - 1 || since < 0) continue;
        // The part of the jump still to go: all but one share, then one fewer each stride.
        const keep = (ease.parts - 1 - strides) / ease.parts;
        offsets.set(slug, { x: half(ease.dx * keep), y: half(ease.dy * keep) });
        const at = ease.at + (strides + 1) * strideMs;
        if (next === undefined || at < next) next = at;
      }
      return { offsets, next };
    },
  };
}

/** Each creature's foot in the list: the bottom middle of its largest figure picture. */
export function feetOf(list: DrawList): Map<string, readonly [number, number]> {
  const best = new Map<string, { area: number; foot: readonly [number, number] }>();
  for (const quad of list.quads) {
    const target = quad.hit?.target;
    if (!quad.figure || target?.kind !== "creature") continue;
    const [a, , , d, e, f] = quad.matrix;
    const area = quad.width * quad.height;
    const held = best.get(target.creature);
    if (held && held.area >= area) continue;
    best.set(target.creature, {
      area,
      foot: [e + (quad.width * a) / 2, f + quad.height * d] as const,
    });
  }
  return new Map([...best].map(([slug, { foot }]) => [slug, foot]));
}

function half(n: number): number {
  return Math.round(n * 2) / 2;
}
