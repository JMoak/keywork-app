import { levelEye } from "@keywork-app/habitat/block";
import { feedLook } from "../feed/look.ts";

// Choices the keeper has not ruled on, each with its alternatives, as the drawn study of
// 5 December offers them. The values in `smallSteadPicks` are the study's picks; a ruling changes
// one line there.

// When the small stead stands: whenever the stead is behind his other work (the console hidden,
// minimised or not the foreground window), stepping away when the stead comes in front; or never.
export const smallSteadShowings = ["when-behind", "never"] as const;

export type SmallSteadShowing = (typeof smallSteadShowings)[number];

// Its size in the app's units, of the three the study draws.
export const smallSteadSizes = {
  small: { width: 300, height: 220 },
  middle: { width: 360, height: 260 },
  large: { width: 480, height: 360 },
} as const;

export type SmallSteadSize = keyof typeof smallSteadSizes;

// The companion and the small stead: two sizes of one thing that one key or press turns into
// each other, or one of them chosen in settings.
export const behindWays = ["two-sizes-of-one-thing", "one-chosen-in-settings"] as const;

export type BehindWay = (typeof behindWays)[number];

export interface SmallSteadPicks {
  readonly marks: "pixels" | "smooth" | "none";
  readonly showing: SmallSteadShowing;
  readonly size: SmallSteadSize;
  readonly behind: BehindWay;
  readonly largerBy: number;
  readonly dimWash: number;
  readonly eye: number;
}

export const smallSteadPicks: SmallSteadPicks = {
  marks: "pixels",
  showing: "when-behind",
  size: "middle",
  behind: "two-sizes-of-one-thing",
  largerBy: 4 / 3,
  dimWash: 0.4,
  eye: levelEye,
};

export const smallSteadTimes = {
  litForMs: 3_000,
  dimMs: 400,
  undimMs: 120,
  markMovesForMs: 3_000,
  turnsIntoMs: 400,
  idleStepMs: 500,
  doublePressMs: 350,
  holdForMenuMs: 500,
} as const;

// The rows below the town, as the study lays them out: three one-line items at rest, two more at
// the larger size, and the longer list opening upward by at most three more. They stand as far
// apart as the feed sets its rows.
export const smallSteadRows = {
  height: 28,
  gap: feedLook.rowGapPx,
  above: 5,
  countRoom: 15,
  atRest: 3,
  moreWhenLarger: 2,
  longerBy: 3,
} as const;

// The view of a town too big for the panel: how much of the town's slab shows below its ground,
// and how far above the foot of the band its lowest place stands, in art units; how long the view
// glides to what matters most, and to a place walked to by key; how seldom it may glide by itself;
// and how close to the band's edge a place may stand, in the app's units, before the view moves
// to show it.
export const smallSteadView = {
  slabShown: 10,
  roomBelow: 8,
  glideMs: 400,
  walkGlideMs: 160,
  glidesAtMostEveryMs: 4_000,
  roomAtTheEdge: 12,
} as const;
