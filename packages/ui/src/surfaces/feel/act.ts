import type { MotionPrefs, Random } from "@keywork-app/habitat";
import type { Mood } from "@keywork-app/protocol";
import type {
  Act,
  ActPart,
  Arriving,
  ConsolePart,
  Desk,
  Leaving,
  ScreenPoint,
  ScreenRect,
  SmallMove,
  SmallMoveName,
  Stagecraft,
  SurfaceId,
  SurfaceShow,
} from "../port.ts";
import { emergeStart, recallEnd, type Standing, travelBetween } from "./arrange.ts";
import { type Beat, beatsFor, fittedWithin, groupsIn, reversed, type Seated } from "./beats.ts";
import { type MotionStyle, motionStyle } from "./choreography.ts";
import {
  type Arrival,
  arrivalFor,
  arrivalMetrics,
  bounceWithin,
  defaultMood,
  hopOrDip,
  keepsItsBeat,
  type Level,
  type Limits,
  leavingMetrics,
  levels,
  limitsFor,
  manners,
  moveFor,
  type Origin,
  patternFor,
  type Said,
  shapesWithALead,
  smallMoveMetrics,
  tempered,
  timing,
  travelMs,
  usualLimits,
} from "./manner.ts";
import type { Signature } from "./signature.ts";

export interface Newcomer {
  readonly show: SurfaceShow;
  readonly origin: Origin;
  readonly from?: ScreenRect | undefined;
  readonly grewFrom?: SurfaceId | undefined;
}

export interface Mover {
  readonly id: SurfaceId;
  readonly from: ScreenRect;
  readonly to: ScreenRect;
}

export interface Leaver {
  readonly id: SurfaceId;
  readonly from: ScreenRect;
  readonly origin: Origin;
  readonly into?: ScreenRect | undefined;
}

// The console stepping aside for what an act brings out, or going home as the last pane leaves.
// Until the act begins it stands where it stood, so everything leaves from and returns to it
// there.
export interface ConsoleStep {
  readonly from: ScreenRect;
  readonly to: ScreenRect;
  readonly maximized: boolean;
  readonly going: "aside" | "home";
}

// Everything the stage reads to decide how one act moves. The desk is the stage it plays on,
// handed in with the scene, and every rect is in screen coordinates.
export interface Scene {
  readonly desk: Desk;
  readonly craft: Stagecraft;
  readonly prefs: MotionPrefs;
  readonly mood: Mood;
  readonly level: Level;
  readonly signature: Signature;
  readonly random: Random;
  readonly said?: Said | undefined;
  readonly lead?: SurfaceId | undefined;
  readonly entering?: readonly Newcomer[] | undefined;
  readonly moving?: readonly Mover[] | undefined;
  readonly leaving?: readonly Leaver[] | undefined;
  readonly standingBy?: readonly Standing[] | undefined;
  readonly creatureAt?: ScreenRect | undefined;
  readonly pointedAt?: SurfaceId | undefined;
  readonly asked?: readonly SmallMove[] | undefined;
  readonly console?: ConsoleStep | undefined;
}

export interface Composed {
  readonly act: Act;
  readonly endsAtMs: number;
  readonly liveliest: boolean;
}

export const actMetrics = {
  creatureSpot: { width: 64, height: 48, fromTheSide: 66, aboveTheFoot: 70 },
  neighbourReachPx: 64,
  unfoldTravelBounce: 0.6,
  tentative: { firstLegShare: 0.55, secondLegAt: 0.62, fromPx: 48 },
  consoleHomeAfterShare: 0.6,
} as const;

export function composedAct(asked: Scene): Composed {
  const scene = asTheActBegins(asked);
  const style = motionStyle(scene.prefs);
  const roles = [...arrivals(scene), ...travels(scene), ...departures(scene)];
  const limits = style === "glide" ? limitsFor(patternFor(saidIn(scene)), scene.mood) : usualLimits;
  const beats = style === "still" ? [] : beatsOf(scene, roles, style, limits);
  const startOf = (id: SurfaceId): number => beats.find((beat) => beat.id === id)?.atMs ?? 0;
  const parts = roles.map((role) => partOf(role, startOf(role.id), style, limits));
  const moves = style === "glide" ? endingMoves(scene, roles, parts) : [];
  const console =
    scene.console === undefined ? undefined : consolePartOf(scene.console, parts, style, scene);
  return {
    act: { parts: parts.toSorted((one, other) => one.atMs - other.atMs), moves, console },
    endsAtMs: Math.max(0, ...parts.map(restsAt), console === undefined ? 0 : landsAt(console)),
    liveliest: style === "glide" && playsItsLiveliest(parts, moves),
  };
}

// The console sets off with what it steps aside for, on a spring of its own length and the
// act's pace, and never overshoots; going home, it waits until its last pane has nearly gone.
function consolePartOf(
  step: ConsoleStep,
  parts: readonly ActPart[],
  style: MotionStyle,
  scene: Scene,
): ConsolePart {
  const { to, maximized, going } = step;
  if (style !== "glide") return { to, atMs: 0, spring: { durationMs: 0, bounce: 0 }, maximized };
  const durationMs = paced(travelMs(travelBetween(step.from, to)), scene);
  const nearlyGone = parts
    .filter((part) => part.leaving !== undefined)
    .map((part) => part.atMs + part.spring.durationMs * actMetrics.consoleHomeAfterShare);
  const atMs = going === "aside" ? 0 : Math.round(Math.max(0, ...nearlyGone));
  return { to, atMs, spring: { durationMs, bounce: 0 }, maximized };
}

function asTheActBegins(scene: Scene): Scene {
  const { console } = scene;
  return console === undefined
    ? scene
    : { ...scene, desk: { ...scene.desk, console: console.from } };
}

// Until the shell says where a creature stands, it stands at the console's foot as the study
// draws it, at the point along the foot nearest the seat.
export function creatureSpotOn(desk: Desk, seat: ScreenRect): ScreenRect {
  const { width, height, fromTheSide, aboveTheFoot } = actMetrics.creatureSpot;
  const home = desk.console;
  const farthestIn = Math.max(home.x + fromTheSide, home.x + home.width - fromTheSide);
  const x = Math.min(farthestIn, Math.max(home.x + fromTheSide, centreOf(seat).x));
  const y = home.y + home.height - aboveTheFoot;
  return { x: Math.round(x - width / 2), y: Math.round(y - height / 2), width, height };
}

export function landsAt({ atMs, spring, via }: Pick<ActPart, "atMs" | "spring" | "via">): number {
  return atMs + (via === undefined ? spring.durationMs : via.thenMs + via.finishMs);
}

// A scaled picture hands over to its window softly, so a pop or an unfold is at rest a little
// after its spring.
export function restsAt(part: ActPart): number {
  return landsAt(part) + handoverOf(part.entering?.how);
}

export function workAreaHolding(desk: Desk, rect: ScreenRect): ScreenRect {
  const { x, y } = centreOf(rect);
  const holds = ({ bounds }: Desk["displays"][number]): boolean =>
    x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height;
  return desk.displays.find(holds)?.workArea ?? desk.workArea;
}

interface Role {
  readonly id: SurfaceId;
  readonly seat: ScreenRect;
  readonly to: ScreenRect;
  readonly lastsMs: number;
  readonly tailMs: number;
  readonly bounce: number;
  readonly coming: boolean;
  readonly entering?: { readonly show: SurfaceShow; readonly how: Arriving } | undefined;
  readonly leaving?: Leaving | undefined;
  readonly stopsShortAt?: ScreenRect | undefined;
  readonly leansToward?: SurfaceId | undefined;
}

function arrivals(scene: Scene): Role[] {
  const inTaskGroups = keepsItsBeat(patternFor(saidIn(scene)), scene.mood);
  return (scene.entering ?? []).map((newcomer) => {
    const arrival = arrivalFor(newcomer.origin, scene.mood, meansOf(scene));
    const seat = newcomer.show.bounds;
    const from = newcomer.from ?? scene.creatureAt ?? creatureSpotOn(scene.desk, seat);
    const { how, springMs, bounce } = shownAs(arrival, scene.desk, seat, from, inTaskGroups);
    return {
      id: newcomer.show.id,
      seat,
      to: seat,
      lastsMs: paced(springMs, scene),
      tailMs: handoverOf(how),
      bounce,
      coming: true,
      entering: { show: newcomer.show, how },
      leansToward: arrival.leans ? newcomer.grewFrom : undefined,
    };
  });
}

interface Shown {
  readonly how: Arriving;
  readonly springMs: number;
  readonly bounce: number;
}

function shownAs(
  arrival: Arrival,
  desk: Desk,
  seat: ScreenRect,
  from: ScreenRect,
  inTaskGroups: boolean,
): Shown {
  const { glide, lift, pop, unfold, rise } = arrivalMetrics;
  const { bounce } = arrival;
  switch (arrival.style) {
    case "glide": {
      const start = emergeStart(desk, seat);
      const springMs = travelMs(travelBetween(start, seat));
      return { how: { style: "glide", from: start, fadeMs: glide.fadeMs }, springMs, bounce };
    }
    case "lift": {
      if (arrival.from === "seat")
        return {
          how: { style: "lift", byPx: lift.byPx, fadeMs: lift.fadeMs },
          springMs: lift.springMs,
          bounce,
        };
      const start = steppedToward(seat, centreOf(from), lift.byPx);
      return {
        how: { style: "glide", from: start, fadeMs: unfold.fadeMs },
        springMs: lift.springMs,
        bounce,
      };
    }
    case "pop":
      return {
        how: { style: "pop", fromScale: pop.fromScale, fadeMs: pop.fadeMs, bounce },
        springMs: inTaskGroups ? pop.inATaskGroupMs : pop.springMs,
        bounce: 0,
      };
    case "unfold": {
      const { fadeMs, springMs } = arrival.from === "building" ? rise : unfold;
      return {
        how: { style: "unfold", from, fadeMs, bounce },
        springMs,
        bounce: bounce * actMetrics.unfoldTravelBounce,
      };
    }
  }
}

function travels(scene: Scene): Role[] {
  const manner = manners[scene.mood];
  const { fromPx } = actMetrics.tentative;
  return (scene.moving ?? []).map(({ id, from, to }) => {
    const far = travelBetween(from, to);
    const hesitates = manner.order === "one-by-one" && far >= fromPx;
    return {
      id,
      seat: to,
      to,
      lastsMs: paced(travelMs(far), scene),
      tailMs: 0,
      bounce: bounceWithin(scene.level, manner.bounce),
      coming: true,
      stopsShortAt: hesitates ? between(from, to, arrivalMetrics.shyOfItsSeat) : undefined,
    };
  });
}

function departures(scene: Scene): Role[] {
  return (scene.leaving ?? []).map(({ id, from, origin, into }) => {
    const arrival = arrivalFor(origin, scene.mood, meansOf(scene));
    const home = into ?? scene.creatureAt ?? creatureSpotOn(scene.desk, from);
    const { to, leaving, springMs } = leftAs(arrival, scene.desk, from, home);
    return {
      id,
      seat: from,
      to,
      lastsMs: paced(springMs * timing.leavingShare, scene),
      tailMs: 0,
      bounce: 0,
      coming: false,
      leaving,
    };
  });
}

interface Left {
  readonly to: ScreenRect;
  readonly leaving: Leaving;
  readonly springMs: number;
}

function leftAs(arrival: Arrival, desk: Desk, stands: ScreenRect, home: ScreenRect): Left {
  const { lift, pop, unfold, rise } = arrivalMetrics;
  const { sinkPx, sinkFadeMs, glideFadeMs, foldFadeMs } = leavingMetrics;
  switch (arrival.style) {
    case "glide": {
      const to = recallEnd(desk, stands);
      return {
        to,
        leaving: { style: "glide", fadeMs: glideFadeMs },
        springMs: travelMs(travelBetween(stands, to)),
      };
    }
    case "lift": {
      const to =
        arrival.from === "seat"
          ? { ...stands, y: stands.y + sinkPx }
          : steppedToward(stands, centreOf(home), sinkPx);
      return { to, leaving: { style: "sink", fadeMs: sinkFadeMs }, springMs: lift.springMs };
    }
    case "pop":
      return {
        to: scaledAbout(stands, pop.fromScale),
        leaving: { style: "fold", fadeMs: foldFadeMs },
        springMs: pop.springMs,
      };
    case "unfold":
      return {
        to: home,
        leaving: { style: "fold", fadeMs: foldFadeMs },
        springMs: arrival.from === "building" ? rise.springMs : unfold.springMs,
      };
  }
}

function beatsOf(scene: Scene, roles: readonly Role[], style: MotionStyle, limits: Limits): Beat[] {
  const manner = manners[scene.mood];
  const lastsOf = (id: SurfaceId): number => {
    const role = roles.find((cast) => cast.id === id);
    return style === "glide" && role !== undefined ? role.lastsMs + role.tailMs : 0;
  };
  const inPattern = (cast: readonly Role[]): Beat[] =>
    beatsFor(
      groupsIn(patternFor(saidIn(scene)), cast.map(seatedIn), {
        lead: scene.lead,
        comesFrom: centreOf(scene.desk.console),
        signature: scene.signature,
      }),
      style === "glide" ? manner : manners[defaultMood],
      { lead: scene.lead, random: scene.random },
    );
  const coming = inPattern(roles.filter((role) => role.coming));
  const going = reversed(inPattern(roles.filter((role) => !role.coming)), scene.lead);
  return [...fittedWithin(coming, lastsOf, limits), ...fittedWithin(going, lastsOf, limits)];
}

function partOf(role: Role, atMs: number, style: MotionStyle, limits: Limits): ActPart {
  if (style !== "glide") return withoutTravel(role, atMs, style);
  const room = limits.withinMs - atMs - role.tailMs;
  const lastsMs = Math.round(Math.max(0, Math.min(role.lastsMs, room)));
  const whole: ActPart = {
    id: role.id,
    to: role.to,
    atMs,
    spring: { durationMs: lastsMs, bounce: role.bounce },
    ...(role.entering !== undefined && { entering: role.entering }),
    ...(role.leaving !== undefined && { leaving: role.leaving }),
  };
  return role.stopsShortAt === undefined ? whole : stoppingShort(whole, role.stopsShortAt);
}

function stoppingShort(whole: ActPart, short: ScreenRect): ActPart {
  const { firstLegShare, secondLegAt } = actMetrics.tentative;
  const lastsMs = whole.spring.durationMs;
  const thenMs = Math.round(lastsMs * secondLegAt);
  return {
    ...whole,
    spring: { durationMs: Math.round(lastsMs * firstLegShare), bounce: 0 },
    via: { at: short, thenMs, finishMs: lastsMs - thenMs },
  };
}

function withoutTravel(role: Role, atMs: number, style: MotionStyle): ActPart {
  const fadeMs = style === "fade" ? leavingMetrics.reducedFadeMs : 0;
  const still = { durationMs: 0, bounce: 0 };
  if (role.leaving !== undefined)
    return { id: role.id, to: role.seat, atMs, spring: still, leaving: { style: "sink", fadeMs } };
  if (role.entering === undefined) return { id: role.id, to: role.to, atMs, spring: still };
  const { show } = role.entering;
  return {
    id: role.id,
    to: role.to,
    atMs,
    spring: still,
    entering: { show, how: { style: "lift", byPx: 0, fadeMs } },
  };
}

function endingMoves(scene: Scene, roles: readonly Role[], parts: readonly ActPart[]): SmallMove[] {
  const manner = manners[scene.mood];
  const coming = roles.filter((role) => role.coming);
  const landingOf = (id: SurfaceId): number =>
    Math.max(0, ...parts.filter((part) => part.id === id).map(landsAt));
  const atRest = Math.max(0, ...coming.map((role) => landingOf(role.id)));
  const lead = leadIn(scene, coming);
  const seatOf = (id: SurfaceId): ScreenRect | undefined =>
    coming.find((role) => role.id === id)?.seat ??
    scene.standingBy?.find((pane) => pane.id === id)?.bounds;
  const set = [...coming.map(seatedIn), ...(scene.standingBy ?? []).map(seatedAs)];
  const newcomers = coming.filter((role) => role.entering !== undefined);

  const leans = newcomers.flatMap((role): SmallMove[] => {
    const partner = role.leansToward === undefined ? undefined : seatOf(role.leansToward);
    const name = moveFor({ what: "arrived-beside-what-it-grew-from" });
    if (role.leansToward === undefined || partner === undefined || name === undefined) return [];
    const atMs = landingOf(role.id);
    const { answerAfterMs, answerStrength } = smallMoveMetrics;
    return [
      { id: role.id, name, toward: centreOf(partner), atMs },
      {
        id: role.leansToward,
        name,
        toward: centreOf(role.seat),
        atMs: atMs + answerAfterMs,
        strength: answerStrength,
      },
    ];
  });

  const withinTheWorkArea = (name: SmallMoveName, seat: ScreenRect | undefined): SmallMoveName =>
    name !== "hop" || seat === undefined
      ? name
      : hopOrDip(seat.y, workAreaHolding(scene.desk, seat).y);

  const hops = newcomers.flatMap((role): SmallMove[] => {
    const alone = newcomers.length === 1 && set.length > 1;
    const name = moveFor({ what: "joined-a-set", mood: scene.mood, alone });
    return name === undefined
      ? []
      : [{ id: role.id, name: withinTheWorkArea(name, role.seat), atMs: landingOf(role.id) }];
  });

  const settles = coming.flatMap((role): SmallMove[] => {
    const name =
      coming.length > 1 ? moveFor({ what: "set-arranged", mood: scene.mood }) : undefined;
    return name === undefined ? [] : [{ id: role.id, name, atMs: atRest }];
  });

  const pointed = scene.pointedAt === undefined ? undefined : moveFor({ what: "pointed-at" });
  const nudges: SmallMove[] = [
    ...(manner.atTheEnd === "lead-nudges" && lead !== undefined
      ? [{ id: lead.id, name: "nudge" as const, atMs: atRest }]
      : []),
    ...(scene.pointedAt !== undefined && pointed !== undefined
      ? [{ id: scene.pointedAt, name: pointed, atMs: landingOf(scene.pointedAt) }]
      : []),
  ];

  const recoils: SmallMove[] =
    manner.atTheEnd === "neighbours-recoil" &&
    levels[scene.level].neighboursReact &&
    lead !== undefined
      ? neighboursOf(lead, set).map((neighbour) => ({
          id: neighbour.id,
          name: "recoil" as const,
          toward: centreOf(lead.seat),
          atMs: landingOf(lead.id),
        }))
      : [];

  const asked = (scene.asked ?? []).map((move) => ({
    ...move,
    name: withinTheWorkArea(move.name, seatOf(move.id)),
    atMs: landingOf(move.id),
  }));

  return oneToAWindow([...asked, ...nudges, ...settles, ...leans, ...hops, ...recoils]);
}

function leadIn(scene: Scene, coming: readonly Role[]): Seated | undefined {
  const named = coming.find((role) => role.id === scene.lead);
  if (named !== undefined) return seatedIn(named);
  const { shape } = scene.said ?? {};
  if (shape === undefined || !shapesWithALead.has(shape)) return undefined;
  const largest = coming.toSorted((one, other) => roomOf(other.seat) - roomOf(one.seat))[0];
  return largest === undefined ? undefined : seatedIn(largest);
}

function neighboursOf(lead: Seated, set: readonly Seated[]): Seated[] {
  const reach = grownBy(lead.seat, actMetrics.neighbourReachPx);
  return set.filter((pane) => pane.id !== lead.id && touches(reach, pane.seat));
}

function oneToAWindow(moves: readonly SmallMove[]): SmallMove[] {
  return moves.filter((move, at) => moves.findIndex((other) => other.id === move.id) === at);
}

function handoverOf(how: Arriving | undefined): number {
  return how?.style === "pop" || how?.style === "unfold" ? arrivalMetrics.handoverMs : 0;
}

function playsItsLiveliest(parts: readonly ActPart[], moves: readonly SmallMove[]): boolean {
  const lively = levels[tempered].bounce;
  const bounces = (part: ActPart): number => {
    const how = part.entering?.how;
    const drawn = how !== undefined && "bounce" in how ? how.bounce : 0;
    return Math.max(part.spring.bounce, drawn);
  };
  return (
    parts.some((part) => bounces(part) > lively) || moves.some((move) => move.name === "recoil")
  );
}

function saidIn(scene: Scene): Said {
  return { ...scene.said, led: scene.said?.led === true || scene.lead !== undefined };
}

function meansOf({ craft, level, signature }: Scene) {
  return { scaled: craft.scaled, level, signature };
}

function paced(ms: number, scene: Scene): number {
  return Math.round(ms * manners[scene.mood].travel * scene.signature.pace);
}

function seatedIn(role: Role): Seated {
  return { id: role.id, seat: role.seat };
}

function seatedAs(pane: Standing): Seated {
  return { id: pane.id, seat: pane.bounds };
}

function steppedToward(rect: ScreenRect, point: ScreenPoint, px: number): ScreenRect {
  const from = centreOf(rect);
  const far = Math.hypot(point.x - from.x, point.y - from.y);
  if (far === 0) return { ...rect, y: rect.y + px };
  return {
    ...rect,
    x: Math.round(rect.x + ((point.x - from.x) / far) * px),
    y: Math.round(rect.y + ((point.y - from.y) / far) * px),
  };
}

function between(from: ScreenRect, to: ScreenRect, share: number): ScreenRect {
  const at = (start: number, end: number): number => Math.round(start + (end - start) * share);
  return {
    x: at(from.x, to.x),
    y: at(from.y, to.y),
    width: at(from.width, to.width),
    height: at(from.height, to.height),
  };
}

function scaledAbout(rect: ScreenRect, scale: number): ScreenRect {
  const width = Math.round(rect.width * scale);
  const height = Math.round(rect.height * scale);
  return {
    x: Math.round(rect.x + (rect.width - width) / 2),
    y: Math.round(rect.y + (rect.height - height) / 2),
    width,
    height,
  };
}

function grownBy(rect: ScreenRect, px: number): ScreenRect {
  return {
    x: rect.x - px,
    y: rect.y - px,
    width: rect.width + 2 * px,
    height: rect.height + 2 * px,
  };
}

function touches(one: ScreenRect, other: ScreenRect): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

function centreOf(rect: ScreenRect): ScreenPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function roomOf(rect: ScreenRect): number {
  return rect.width * rect.height;
}
