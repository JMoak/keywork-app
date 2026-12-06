import type { FeedItem, FeedState, Mood } from "@keywork-app/protocol";
import {
  arrivalFor,
  type FreeArrival,
  type Happening,
  manners,
  moveFor,
  smallMoveMetrics,
  smallMoveMs,
  timing,
} from "../surfaces/feel/manner.ts";
import { signatureOf } from "../surfaces/feel/signature.ts";
import type { SmallMoveName, Spring } from "../surfaces/port.ts";
import type { Entered } from "./entering.ts";
import { needsHim } from "./order.ts";

// The feed's own figures inside the feel's ranges, as the drawn study gives them. An item is a
// small thing, so its lift, its pop and its small moves are smaller than a window's.
export const feedMotion = {
  lift: { byPx: 10, fadeMs: 140, springMs: 400 },
  pop: { fromScale: 0.9, fadeMs: 80, springMs: 300 },
  unfold: { fromScale: 0.2, fadeMs: 90, springMs: 320, travelBounce: 0.6 },
  plain: { fadeMs: 80 },
  unannounced: { fadeMs: 140 },
  room: { durationMs: 300, bounce: 0 },
  leaving: { fadeMs: 200, toScale: 0.97 },
  give: { toScale: 0.97, in: { durationMs: 100, bounce: 0 }, heldMs: 130 },
  givesBack: { durationMs: 220, bounce: 0.1 },
  ringFadeMs: 150,
  breathesAfterMs: 300,
  smallMoveShare: 0.45,
  swellShare: 1.6,
  reducedFadeMs: 120,
  reducedDipTo: 0.55,
} as const;

export const roomSpring: Spring = feedMotion.room;

export type Arriving =
  | { readonly style: "lift"; readonly spring: Spring }
  | { readonly style: "pop"; readonly spring: Spring }
  | { readonly style: "unfold"; readonly spring: Spring; readonly travel: Spring }
  | { readonly style: "plain" };

// An item that needs him is first and plain. Any other arrives as a window of its creature
// would with nowhere to come from: calm and tentative lift, brisk and decisive pop, eager and
// playful unfold from the creature, and pop where the creature is not on the page.
export function arrivingAs(item: FeedItem, mood: Mood, creatureOnPage: boolean): Arriving {
  if (needsHim(item)) return { style: "plain" };
  const bounce = manners[mood].bounce;
  const style = styleFor(item, mood, creatureOnPage);
  const spring = { durationMs: feedMotion[style].springMs, bounce };
  if (style !== "unfold") return { style, spring };
  return { style, spring, travel: { ...spring, bounce: bounce * feedMotion.unfold.travelBounce } };
}

export function arrivalLastsMs(arriving: Arriving): number {
  return arriving.style === "plain" ? feedMotion.plain.fadeMs : arriving.spring.durationMs;
}

// Several arriving together start in reading order a slight gap apart, and the gap gives way
// so that the last is at rest within the feel's half second of the first start.
export function startsApart(lasts: readonly number[]): number[] {
  if (lasts.length < 2) return lasts.map(() => 0);
  const roomMs = Math.max(0, timing.restWithinMs - Math.max(...lasts));
  const gap = Math.min(timing.apartMs, roomMs / (lasts.length - 1));
  return lasts.map((_, at) => Math.round(at * gap));
}

export type Played =
  | { readonly plays: "arrival" }
  | { readonly plays: "state"; readonly move: SmallMoveName | undefined }
  | { readonly plays: "nothing" };

// What a change shown on the feed plays. A new line alone moves nothing.
export function playedFor({ why, item }: Entered): Played {
  if (why === "added" || why === "back") return { plays: "arrival" };
  return why === "state" ? { plays: "state", move: moveOnBecoming(item.state) } : stayedPut;
}

export function moveOnBecoming(state: FeedState): SmallMoveName | undefined {
  if (state === "earned") return "hop";
  const happened = happenings[state];
  return happened === undefined ? undefined : moveFor(happened);
}

export interface Offset {
  readonly dx: number;
  readonly dy: number;
  readonly swell: number;
  readonly pulse: number;
}

export const still: Offset = { dx: 0, dy: 0, swell: 0, pulse: 0 };

// The shape of a small move at a share of its length, at an item's size.
export function smallMoveAt(name: SmallMoveName, share: number): Offset {
  const shape = shapes[name];
  if (shape === undefined || share < 0 || share > 1) return still;
  const { dx = 0, dy = 0, swell = 0, pulse = 0 } = shape(share);
  const { smallMoveShare, swellShare } = feedMotion;
  return { dx: dx * smallMoveShare, dy: dy * smallMoveShare, swell: swell * swellShare, pulse };
}

export function smallMoveLastsMs(name: SmallMoveName): number {
  return smallMoveMs[name];
}

const stayedPut: Played = { plays: "nothing" };

const happenings: Readonly<Partial<Record<FeedState, Happening>>> = {
  delivered: { what: "marked", tone: "good" },
  stopped: { what: "marked", tone: "bad" },
  "needs-you": { what: "signalled", signal: "needs-you" },
};

function styleFor(item: FeedItem, mood: Mood, creatureOnPage: boolean): FreeArrival {
  const signature = signatureOf(item.creature ?? undefined);
  const { style } = arrivalFor("nowhere", mood, {
    scaled: true,
    level: manners[mood].level,
    signature,
  });
  if (style === "glide") return "pop";
  return style === "unfold" && !creatureOnPage ? "pop" : style;
}

const turn = 2 * Math.PI;
const { breaths, hopRisesPx } = smallMoveMetrics;

const shapes: Readonly<Partial<Record<SmallMoveName, (share: number) => Partial<Offset>>>> = {
  nod: (share) => ({ dy: 9 * Math.sin(Math.PI * share) }),
  shake: (share) => ({ dx: 8 * Math.sin(turn * 3 * share) * (1 - share) }),
  hop: (share) => ({
    dy:
      share < 0.66
        ? -hopRisesPx * Math.sin((Math.PI * share) / 0.66)
        : -5 * Math.sin((Math.PI * (share - 0.66)) / 0.34),
  }),
  breathe: (share) => {
    const breath = 0.5 - 0.5 * Math.cos(turn * breaths * share);
    return { swell: 0.012 * breath, pulse: breath };
  },
};
