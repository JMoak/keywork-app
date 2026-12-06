import type {
  ArrangementRelation,
  ArrangementShape,
  MarkTone,
  Mood,
  SettingSignal,
} from "@keywork-app/protocol";
import type { SmallMoveName } from "../port.ts";
import type { Signature } from "./signature.ts";

export type { SmallMoveName };

export type Level = "composed" | "lively" | "game";

export type Order = "as-given" | "one-by-one" | "from-the-middle" | "at-once";

export type Ending = "newcomer-hops" | "neighbours-recoil" | "lead-nudges" | "all-settle";

export type ArrivalStyle = "glide" | "lift" | "pop" | "unfold";

export type FreeArrival = Exclude<ArrivalStyle, "glide">;

export interface Manner {
  readonly level: Level;
  readonly travel: number;
  readonly bounce: number;
  readonly gaps: number;
  readonly order: Order;
  readonly leadAheadMs: number;
  readonly atTheEnd: Ending | undefined;
  readonly arrives: readonly FreeArrival[];
  readonly restWithinMs: number;
}

export const manners: Readonly<Record<Mood, Manner>> = {
  calm: {
    level: "composed",
    travel: 1.5,
    bounce: 0,
    gaps: 2,
    order: "as-given",
    leadAheadMs: 0,
    atTheEnd: undefined,
    arrives: ["lift"],
    restWithinMs: 800,
  },
  brisk: {
    level: "lively",
    travel: 1,
    bounce: 0,
    gaps: 1,
    order: "as-given",
    leadAheadMs: 0,
    atTheEnd: undefined,
    arrives: ["pop"],
    restWithinMs: 500,
  },
  eager: {
    level: "lively",
    travel: 0.8,
    bounce: 0.15,
    gaps: 0.5,
    order: "as-given",
    leadAheadMs: 0,
    atTheEnd: "newcomer-hops",
    arrives: ["unfold"],
    restWithinMs: 500,
  },
  playful: {
    level: "game",
    travel: 1.1,
    bounce: 0.3,
    gaps: 1,
    order: "from-the-middle",
    leadAheadMs: 0,
    atTheEnd: "neighbours-recoil",
    arrives: ["unfold", "pop"],
    restWithinMs: 500,
  },
  urgent: {
    level: "composed",
    travel: 0.7,
    bounce: 0,
    gaps: 0,
    order: "at-once",
    leadAheadMs: 40,
    atTheEnd: "lead-nudges",
    arrives: ["pop"],
    restWithinMs: 500,
  },
  decisive: {
    level: "lively",
    travel: 0.9,
    bounce: 0,
    gaps: 0,
    order: "at-once",
    leadAheadMs: 0,
    atTheEnd: "all-settle",
    arrives: ["pop"],
    restWithinMs: 500,
  },
  tentative: {
    level: "composed",
    travel: 1.3,
    bounce: 0,
    gaps: 1,
    order: "one-by-one",
    leadAheadMs: 0,
    atTheEnd: undefined,
    arrives: ["lift"],
    restWithinMs: 800,
  },
};

export interface LevelAllows {
  readonly bounce: number;
  readonly neighboursReact: boolean;
}

export const levels: Readonly<Record<Level, LevelAllows>> = {
  composed: { bounce: 0, neighboursReact: false },
  lively: { bounce: 0.15, neighboursReact: false },
  game: { bounce: 0.3, neighboursReact: true },
};

export const liveliest: Level = "game";

export const tempered: Level = "lively";

export const defaultMood: Mood = "brisk";

export const timing = {
  apartMs: 20,
  restWithinMs: 500,
  byTaskWithinMs: 650,
  startedWithinMs: 160,
  beatMs: 120,
  leastTaskBeatMs: 100,
  leastSqueeze: 0.4,
  leavingShare: 0.5,
  regroupAfterLeavingMs: 60,
} as const;

export const springTravel = { shortestMs: 180, longestMs: 400, perRootOfAThousandPx: 120 } as const;

export function travelMs(distancePx: number): number {
  const { shortestMs, longestMs, perRootOfAThousandPx } = springTravel;
  const byDistance = shortestMs + perRootOfAThousandPx * Math.sqrt(Math.max(0, distancePx) / 1000);
  return Math.round(Math.min(longestMs, Math.max(shortestMs, byDistance)));
}

export const arrivalMetrics = {
  glide: { fadeMs: 0 },
  lift: { byPx: 22, fadeMs: 110, springMs: 260, bounce: 0 },
  pop: { fromScale: 0.86, fadeMs: 80, springMs: 300, inATaskGroupMs: 240, bounce: 0.2 },
  unfold: { fadeMs: 90, springMs: 340, bounce: 0.14 },
  rise: { fadeMs: 90, springMs: 340, bounce: 0.1 },
  shyOfItsSeat: 0.86,
  handoverMs: 100,
} as const;

export const leavingMetrics = {
  sinkPx: 18,
  sinkFadeMs: 110,
  glideFadeMs: 90,
  foldFadeMs: 90,
  reducedFadeMs: 120,
} as const;

// Where a window comes from. The thing the keeper pressed to set it out is looked for before any
// other, and the window unfolds from it and folds back into it.
export type Origin = "pressed" | "console" | "pane" | "building" | "nowhere";

export type StartsFrom = "pressed" | "console" | "pane" | "building" | "creature" | "seat";

export interface Arrival {
  readonly style: ArrivalStyle;
  readonly from: StartsFrom;
  readonly bounce: number;
  readonly leans: boolean;
}

export interface Means {
  readonly scaled: boolean;
  readonly level: Level;
  readonly signature: Signature;
}

export function arrivalFor(origin: Origin, mood: Mood, means: Means): Arrival {
  const drawn = asDrawnInTheStudy(origin, mood, means);
  return means.scaled ? drawn : withoutAScaledPicture(drawn, mood, means.level);
}

export type Pattern = "by-task" | "in-line" | "together" | "ripple" | "sweep";

export interface Said {
  readonly relation?: ArrangementRelation | undefined;
  readonly shape?: ArrangementShape | undefined;
  readonly led: boolean;
}

export const shapesWithALead: ReadonlySet<ArrangementShape> = new Set<ArrangementShape>([
  "lead-and-cards",
  "lead-and-stack",
  "split",
]);

export function patternFor({ relation, shape, led }: Said): Pattern {
  if (relation === "tasks") return "by-task";
  if (relation === "sequence") return "in-line";
  if (relation === "alternatives") return "together";
  return led || (shape !== undefined && shapesWithALead.has(shape)) ? "ripple" : "sweep";
}

export interface Limits {
  readonly withinMs: number;
  readonly leastSqueeze: number;
  readonly leastBeatMs: number;
}

export const usualLimits: Limits = {
  withinMs: timing.restWithinMs,
  leastSqueeze: timing.leastSqueeze,
  leastBeatMs: 0,
};

// Everything is at rest within half a second, with two exceptions: tasks keep a beat between
// them, because the beat is the meaning, and a mood that is slow on purpose is given the time
// its travel takes, so only its gaps give way.
export function limitsFor(pattern: Pattern, mood: Mood): Limits {
  const { restWithinMs } = manners[mood];
  const slowOnPurpose = restWithinMs > timing.restWithinMs;
  const byTask = keepsItsBeat(pattern, mood);
  return {
    withinMs: Math.max(restWithinMs, byTask ? timing.byTaskWithinMs : 0),
    leastSqueeze: slowOnPurpose ? 0 : timing.leastSqueeze,
    leastBeatMs: byTask ? timing.leastTaskBeatMs : 0,
  };
}

export function keepsItsBeat(pattern: Pattern, mood: Mood): boolean {
  return pattern === "by-task" && manners[mood].order !== "at-once";
}

export const smallMoveMs: Readonly<Record<SmallMoveName, number>> = {
  nudge: 380,
  nod: 240,
  shake: 340,
  hop: 380,
  lean: 320,
  settle: 300,
  breathe: 3600,
  recoil: 220,
};

export const smallMoveMetrics = {
  answerAfterMs: 80,
  answerStrength: 1 / 3,
  breaths: 3,
  hopRisesPx: 16,
} as const;

// A hop rises above where the window stands, so a window at the top of its work area has no
// room for one and dips instead, as a nod does.
export function hopOrDip(top: number, workAreaTop: number): SmallMoveName {
  return top - workAreaTop >= smallMoveMetrics.hopRisesPx ? "hop" : "nod";
}

export type Happening =
  | { readonly what: "marked"; readonly tone: MarkTone | undefined }
  | { readonly what: "signalled"; readonly signal: SettingSignal }
  | { readonly what: "pointed-at" }
  | { readonly what: "arrived-beside-what-it-grew-from" }
  | { readonly what: "joined-a-set"; readonly mood: Mood; readonly alone: boolean }
  | { readonly what: "set-arranged"; readonly mood: Mood }
  | { readonly what: "delivery-landed" };

export function moveFor(happening: Happening): SmallMoveName | undefined {
  switch (happening.what) {
    case "marked":
      return happening.tone === undefined ? undefined : movesByTone[happening.tone];
    case "signalled":
      return happening.signal === "critical" ? "shake" : "breathe";
    case "pointed-at":
      return "nudge";
    case "arrived-beside-what-it-grew-from":
      return "lean";
    case "joined-a-set":
      return happening.alone && hopsAsItJoins.has(happening.mood) ? "hop" : undefined;
    case "set-arranged":
      return endsWith(happening.mood, "all-settle") ? "settle" : undefined;
    case "delivery-landed":
      return "settle";
  }
}

export const hopsAsItJoins: ReadonlySet<Mood> = new Set<Mood>(["eager", "playful"]);

export const movesTowardAPoint: ReadonlySet<SmallMoveName> = new Set<SmallMoveName>([
  "lean",
  "nudge",
  "recoil",
]);

export const tellingMoves: ReadonlySet<SmallMoveName> = new Set<SmallMoveName>([
  "shake",
  "breathe",
  "nudge",
  "nod",
]);

export function bounceWithin(level: Level, ...asked: readonly number[]): number {
  return Math.min(levels[level].bounce, Math.max(0, ...asked));
}

const movesByTone: Readonly<Record<MarkTone, SmallMoveName | undefined>> = {
  good: "nod",
  caution: undefined,
  bad: "shake",
};

const fromSomewhere: Readonly<Record<Exclude<Origin, "nowhere">, Pick<Arrival, "style" | "from">>> =
  {
    pressed: { style: "unfold", from: "pressed" },
    console: { style: "glide", from: "console" },
    pane: { style: "unfold", from: "pane" },
    building: { style: "unfold", from: "building" },
  };

const fromNowhere: Readonly<Record<FreeArrival, StartsFrom>> = {
  lift: "seat",
  pop: "seat",
  unfold: "creature",
};

function asDrawnInTheStudy(origin: Origin, mood: Mood, { level, signature }: Means): Arrival {
  const manner = manners[mood];
  const { style, from } =
    origin === "nowhere" ? reachedForFirst(manner.arrives, signature) : fromSomewhere[origin];
  return {
    style,
    from,
    bounce: bounceWithin(level, ownBounce(style, from), manner.bounce),
    leans: from === "pane",
  };
}

function reachedForFirst(
  allowed: readonly FreeArrival[],
  signature: Signature,
): Pick<Arrival, "style" | "from"> {
  const style = allowed[signature.reach % Math.max(1, allowed.length)] ?? "lift";
  return { style, from: fromNowhere[style] };
}

function ownBounce(style: ArrivalStyle, from: StartsFrom): number {
  if (style === "pop") return arrivalMetrics.pop.bounce;
  if (style !== "unfold") return 0;
  return from === "building" ? arrivalMetrics.rise.bounce : arrivalMetrics.unfold.bounce;
}

function withoutAScaledPicture(arrival: Arrival, mood: Mood, level: Level): Arrival {
  if (arrival.style !== "pop" && arrival.style !== "unfold") return arrival;
  const from = arrival.style === "pop" ? "seat" : arrival.from;
  return { ...arrival, style: "lift", from, bounce: bounceWithin(level, manners[mood].bounce) };
}

function endsWith(mood: Mood, ending: Ending): boolean {
  return manners[mood].atTheEnd === ending;
}
