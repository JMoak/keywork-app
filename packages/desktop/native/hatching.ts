// "Who should work with you?", as the town plays it. The creatures he may pick stand along the
// street before the hall's open door, and the workshop beside it flies the colour of the one he is
// looking at: that one stands forward and looks at him, the others stand back and look at it. The
// one he gives a name nods, walks to its door and the light goes on, and the town goes on from
// there as the town it lives in. Every picture is a function of the card and the time.
import {
  type ArtOffset,
  axesOf,
  type BlockWorld,
  type CastMember,
  type DrawList,
  eighthTurn,
  type FacedStand,
  type Plot,
  type Point,
  projectorOf,
  type Ring,
  ringOver,
  type TownChange,
  type View,
} from "../../habitat/src/block/index.ts";
import { cellAt } from "../../habitat/src/block/model.ts";
import { creatureIds } from "../../habitat/src/skins/index.ts";
import { createLife, nextOffsetChange, seedOf } from "../../ui/src/panes/stead/block/life.ts";
import { earliest, strideMs } from "../../ui/src/panes/stead/block/next-frame.ts";
import { arrivalRing, whereItHappened } from "../../ui/src/panes/stead/block/scene-motion.ts";
import { eighthMs, stepMs } from "../../ui/src/panes/stead/block/troupe.ts";
import { figureMoveAt } from "../../ui/src/small-stead/figure-moves.ts";
import type { TownFrame, townFrames } from "./blocks.ts";
import type { Doings } from "./doings.ts";
import { hatchlings } from "./first.ts";
import type { GateFigure, Hatching } from "./gates.ts";
import type { Contact } from "./town.ts";

type Frames = typeof townFrames;

/** Where they stand along the street, clear of the door in its middle. */
const places = [-76, -36, 36, 76] as const;
/** Their pictures at rest are drawn looking right; every other creature's look left. */
const drawnRight: ReadonlySet<string> = new Set(["beaver", "newfie", "hippo"]);
/** How far the one he is looking at stands forward of its place, and the others back. */
const forward = 3;
const back = -2;
/** A step forward or back, in the time of the hop it is taken with. */
const stepAsideMs = 380;
/** Nobody else stands this near to the door it goes to. */
const makesRoom = 30;
/** It has heard its name: it nods before it sets off. */
export const nodMs = 620;
/** Art pixels to each of its steps. */
const pace = 3;
/** Once it stands at its door: its light goes on, it waves, and the street becomes its own. */
export const lightMs = 180;
export const aloneMs = 1_300;

/** A value on its way: an angle against the front, or a depth on the street. */
interface Way {
  readonly from: number;
  readonly to: number;
  readonly at: number;
}

interface Track {
  readonly from: Point;
  readonly to: Point;
  readonly startsAt: number;
}

interface Arrival {
  readonly id: number;
  readonly change: TownChange;
  readonly ring: Ring;
  readonly started: number;
}

interface Before {
  readonly model: BlockWorld;
  readonly view: View;
}

interface Play {
  readonly contacts: readonly Contact[];
  readonly homes: Map<number, ReturnType<Frames>>;
  readonly life: ReturnType<typeof createLife>;
  cast: readonly CastMember[] | undefined;
  /** The wall's time at the first picture, and the window's own then. */
  clock: { readonly at: number; readonly elapsed: number };
  now: number;
  card: Hatching;
  pick: number;
  pickedAt: number;
  tracks: Track[];
  turns: Way[];
  depths: Way[];
  /** When the chosen one stands at its door, once it is on its way. */
  homeAt: number | undefined;
  alone: boolean;
  arrival: Arrival | undefined;
  over: boolean;
}

const plays = new WeakMap<Doings, Play>();
// Above any number the town's own arrivals reach.
let arrivalId = 1_000_000;

/** Whether the creatures of the card have the street, or the chosen one is still on its way. */
export function hatches(doings: Doings | undefined, people: number): boolean {
  if (!doings?.hatching) return false;
  if (people === 0) return true;
  const play = plays.get(doings);
  return !!doings.hatching.went && !!play && !play.over;
}

/** What each is called before it has a name: "Newfie, in yellow". */
export function candidateLine({ figure, hue }: GateFigure): string {
  return `${figure.charAt(0).toUpperCase()}${figure.slice(1)}, in ${hue}`;
}

/** The town while the card stands and until the chosen one is home. */
export async function hatchingFrame(
  doings: Doings,
  request: readonly number[],
  frames: Frames,
  before?: Before,
): Promise<TownFrame> {
  const card = doings.hatching;
  const chosen = request[16] ?? 0;
  if (!card || chosen > card.figures.length) throw new Error("Invalid town camera");
  const elapsed = request[7] ?? 0;
  const { play, fresh } = playOf(doings, card, elapsed);
  const animate = (request[13] ?? 1) !== 0 && (request[4] ?? 0) === 0;
  play.now = Math.max(play.clock.at, play.clock.at + elapsed - play.clock.elapsed);
  const { now } = play;
  const pick = card.went?.place ?? (chosen ? chosen - 1 : play.pick);

  const plain = request.map((n, i) => (i >= 14 && i <= 16 ? 0 : n));
  const home = await homeOf(play, pick, frames)(plain);
  if (home.mode !== 0) return home;
  const cast = play.cast ?? (await frames(play.contacts, { items: [] })(plain)).town.cast;
  play.cast = cast;

  const door = home.standing?.get("r0") ?? { x: places[0], z: 0 };
  if (fresh) begin(play, pick, door.z, now);
  if (fresh && animate && before && sameSize(before.view, home.view))
    play.arrival = opening(before, home, now);
  if (fresh && play.arrival) {
    // Once they are all there, the one before the door steps forward.
    const { ring } = play.arrival;
    look(play, pick, now + ring.delayMs + ring.ms);
  } else if (play.card !== card) follow(play, card, door, now);
  else if (pick !== play.pick) look(play, pick, now);
  if (play.homeAt !== undefined && !play.alone && (!animate || now >= play.homeAt + aloneMs)) {
    // The street is its own from here: what the town shows for one who moves in passes over it.
    play.alone = true;
    if (animate) play.arrival = movedIn(home, play.homeAt + aloneMs);
  }
  if (play.arrival && (!animate || ringOver(play.arrival.ring, now - play.arrival.started)))
    play.arrival = undefined;

  const at = animate ? now : Number.MAX_SAFE_INTEGER;
  const front = home.rest.angle;
  // Down the picture where the street is seen level, toward him on the ground where from above.
  const level = 1 - Math.min(1, (request[3] ?? 0) / 1000);
  const shown = projectorOf(home.town, home.camera, home.view);
  const standing = new Map<string, FacedStand>();
  const offsets = new Map<string, ArtOffset>();
  const members: CastMember[] = [];
  const dues: (number | undefined)[] = [];
  for (const [i, member] of cast.entries()) {
    const [track, turn, depth] = [play.tracks[i], play.turns[i], play.depths[i]];
    if (!track || !turn || !depth || (play.alone && i !== pick)) continue;
    const slug = slugOf(i);
    const walk = walkAt(track, at);
    const deep = depthAt(depth, at);
    const hop = i === pick && animate ? figureMoveAt("hop", now - play.pickedAt) : undefined;
    // Home, it stands as the town has everyone stand there; until then right where it goes.
    const housed = i === pick && play.homeAt !== undefined && at >= play.homeAt;
    const point = { x: walk.at.x, z: walk.at.z + 2 * deep };
    const own = housed ? home.town.cast[0]?.home : undefined;
    const plot = own ?? plotAt(point);
    const { seat: _seat, ...free } = member;
    members.push({ ...free, slug, home: plot, stands: plot });
    standing.set(slug, {
      ...point,
      loose: !housed,
      heading: walk.heading ?? front + turnAt(turn, at),
      ...(walk.stride !== undefined && { stride: walk.stride }),
    });
    // The street is drawn in houses, closer together than they stand: a walk goes evenly all the same.
    const across = (x: number) => shown(x, 0, point.z)[0];
    const even = across(track.from.x) + walk.share * (across(track.to.x) - across(track.from.x));
    const x = walk.stride === undefined ? 0 : Math.round(even - across(walk.at.x));
    const y = Math.round(deep * level) + (hop?.y ?? 0);
    if (x || y) offsets.set(slug, { x, y });
    dues.push(walk.next, nextTurn(turn, at), nextDepth(depth, at));
  }
  dues.push(nextOffsetChange((t) => figureMoveAt("hop", t - play.pickedAt), now));
  const lived = play.life.at({ ...home.town, cast: members }, standing, now, {
    toward: front,
    eye: axesOf(home.camera),
    seeds: new Map(play.contacts.map(({ key }, i) => [slugOf(i), seedOf(key)])),
    listening: { slug: slugOf(pick), since: play.pickedAt, until: play.homeAt },
    heard: card.went ? [{ slug: slugOf(pick), at: card.went.at }] : [],
    replies: new Map([[slugOf(pick), play.homeAt ?? play.pickedAt]]),
    reduced: !animate,
  });
  for (const [slug, by] of lived.offsets) {
    const own = offsets.get(slug) ?? { x: 0, y: 0 };
    offsets.set(slug, { x: own.x + by.x, y: own.y + by.y });
  }
  const { homeAt, arrival } = play;
  play.over = homeAt !== undefined && play.alone && !arrival;
  if (homeAt !== undefined) dues.push(homeAt, homeAt + lightMs, homeAt + aloneMs);
  return {
    ...home,
    // The walk hangs on what the reader hears, and a ring is drawn over the picture before it.
    foreseen: home.foreseen && !arrival && (!card.went || play.over),
    town: lived.world,
    standing: lived.standing,
    offsets,
    clock: now,
    at: animate ? now : undefined,
    dueAt: animate
      ? earliest(
          now,
          home.dueAt === undefined ? undefined : now + home.dueAt - home.clock,
          lived.next,
          play.pickedAt,
          arrival && now + strideMs,
          ...dues,
        )
      : undefined,
    pacing: undefined,
    chosen: undefined,
    figure: undefined,
    arrival: arrival && { ...arrival, elapsed: now - arrival.started },
    focus: slugOf(pick),
    marks: new Map(),
    stage: {
      ...home.stage,
      residentKeys: new Map(play.contacts.map(({ key }, i) => [slugOf(i), key])),
    },
    // Once one is chosen the others are no longer there to pick.
    says: new Map(
      card.figures
        .map((one, i) => [slugOf(i), candidateLine(one)] as const)
        .filter((_, i) => !card.went || i === pick),
    ),
  };
}

/** Only the creatures he may pick take a press and say who they are; the houses stand quiet. */
export function onlyThese(list: DrawList, says: ReadonlyMap<string, string>): DrawList {
  const quads = list.quads.map((quad) => {
    const target = quad.hit?.target;
    const line = target?.kind === "creature" ? says.get(target.creature) : undefined;
    if (line !== undefined) return { ...quad, caption: { line } };
    const { caption: _caption, ...rest } = quad;
    return { ...rest, hit: undefined };
  });
  return { ...list, quads };
}

/** The town's first resident is the one the workshop is for, so these are counted from the second. */
function slugOf(i: number) {
  return `r${i + 1}`;
}

function playOf(doings: Doings, card: Hatching, elapsed: number) {
  const known = plays.get(doings);
  const same = (figures: readonly GateFigure[]) =>
    JSON.stringify(figures) === JSON.stringify(card.figures);
  if (known && same(known.card.figures)) return { play: known, fresh: false };
  const at = Date.now();
  const play: Play = {
    contacts: card.figures.map(contactOf),
    homes: new Map(),
    life: createLife(),
    cast: undefined,
    clock: { at, elapsed },
    now: at,
    card,
    // The one beside the open door is picked to begin with.
    pick: Math.floor(Math.max(0, card.figures.length - 1) / 2),
    pickedAt: at,
    tracks: [],
    turns: [],
    depths: [],
    homeAt: undefined,
    alone: false,
    arrival: undefined,
    over: false,
  };
  plays.set(doings, play);
  return { play, fresh: true };
}

function contactOf({ figure, hue }: GateFigure, i: number): Contact {
  const known = hatchlings.find((one) => one.skin === figure && one.hue === hue);
  const skin = creatureIds.findIndex((id) => id === figure);
  return {
    name: figure,
    slug: figure,
    conversation: `hatch-${i}`,
    key: `hatch-${i}`,
    skin: Math.max(0, skin),
    seed: known?.seed ?? i,
    created: new Date().toISOString(),
  };
}

/** The town as it would be with this one living in it, its light on once it is home. */
function homeOf(play: Play, pick: number, frames: Frames) {
  const known = play.homes.get(pick);
  if (known) return known;
  const contact = play.contacts[pick];
  if (!contact) throw new Error("Nobody stands there");
  const lit = () => play.homeAt !== undefined && play.now >= play.homeAt + lightMs;
  const draw = frames([contact], { items: [] }, Date.now(), new WeakMap(), undefined, lit);
  play.homes.set(pick, draw);
  return draw;
}

/** They stand along the street, each looking toward the door until one is looked at. */
function begin(play: Play, pick: number, z: number, now: number) {
  const count = play.contacts.length;
  play.tracks = play.contacts.map((_, i) => {
    const x = count === places.length ? places[i] : Math.round((i - (count - 1) / 2) * 36);
    const at = { x: x ?? 0, z };
    return { from: at, to: at, startsAt: now };
  });
  play.turns = play.tracks.map(({ to }, i) => still(aside(play, i, to.x < 0), now));
  play.depths = play.tracks.map(() => still(0, now));
  look(play, pick, now);
}

/** The heading its picture at rest looks right with, or left: that picture is turned over for it. */
function aside(play: Play, i: number, right: boolean) {
  return right === drawnRight.has(play.contacts[i]?.name ?? "") ? -eighthTurn : eighthTurn;
}

/** He looks at one of them: it comes forward, and the others look at it. */
function look(play: Play, pick: number, at: number) {
  const { now } = play;
  const toward = play.tracks[pick]?.to.x ?? 0;
  play.pick = pick;
  play.pickedAt = at;
  play.turns = play.turns.map((turn, i) => {
    const x = play.tracks[i]?.to.x ?? 0;
    const to = i === pick ? 0 : aside(play, i, x < toward);
    return to === turn.to && at <= now ? turn : { from: turnAt(turn, now), to, at };
  });
  play.depths = play.depths.map((depth, i) => {
    const to = i === pick ? forward : back;
    return to === depth.to && at <= now ? depth : { from: depthAt(depth, now), to, at };
  });
}

/** Another card, or the answer to this one. */
function follow(play: Play, card: Hatching, door: Point, now: number) {
  play.card = card;
  play.homeAt = undefined;
  play.alone = false;
  play.arrival = undefined;
  if (!card.went) {
    // Its name would not do: whoever set off comes back to its place, and he picks again.
    play.tracks = play.tracks.map((track, i) => {
      const x = play.contacts.length === places.length ? places[i] : track.from.x;
      return {
        from: walkAt(track, now).at,
        to: { x: x ?? track.from.x, z: door.z },
        startsAt: now,
      };
    });
    look(play, play.pick, now);
    return;
  }
  const { place, at } = card.went;
  if (place !== play.pick) look(play, place, now);
  const from = play.tracks[place]?.to ?? door;
  const startsAt = Math.max(now, at + nodMs);
  const way = { from, to: { x: door.x, z: door.z }, startsAt };
  const homeAt = startsAt + walkMs(way);
  play.tracks = play.tracks.map((track, i) => {
    if (i === place) return way;
    // Whoever stands before that door makes room, and takes the place the other leaves.
    if (Math.abs(track.to.x - door.x) >= makesRoom) return track;
    return { from: track.to, to: { x: from.x, z: track.to.z }, startsAt };
  });
  play.turns = play.turns.map((turn, i) => {
    const track = play.tracks[i];
    if (!track) return turn;
    if (i === place) return { from: from.x > door.x ? -2 * eighthTurn : 0, to: 0, at: homeAt };
    // The others look after it as it passes them.
    const passes = startsAt + walkMs({ from, to: track.to, startsAt });
    const moved = startsAt + walkMs(track);
    return {
      from: turnAt(turn, now),
      to: aside(play, i, track.to.x < door.x),
      at: Math.min(homeAt, Math.max(passes, moved)),
    };
  });
  play.depths = play.depths.map((depth, i) =>
    i === place ? { from: forward, to: 0, at: homeAt - stepAsideMs } : depth,
  );
  play.homeAt = homeAt;
}

/** The street fills as the town shows anyone who moves in: the house first, then all around it. */
function opening(before: Before, home: TownFrame, now: number): Arrival | undefined {
  const at = whereItHappened(home.town, "r0");
  if (!at) return undefined;
  const change: TownChange = { kind: "creature", creature: "r0", at };
  const ring = arrivalRing(before.model, before.view, home.town, home.rest, home.view, change);
  return { id: ++arrivalId, change, ring, started: now };
}
function movedIn(home: TownFrame, started: number): Arrival | undefined {
  const at = whereItHappened(home.town, "r0");
  if (!at) return undefined;
  const change: TownChange = { kind: "honour", holder: "r0", at };
  const ring = arrivalRing(home.town, undefined, home.town, home.rest, home.view, change);
  return { id: ++arrivalId, change, ring, started };
}

function sameSize(one: View, other: View) {
  return one.width === other.width && one.height === other.height;
}

function plotAt({ x, z }: Point): Plot {
  const ground = { x0: x - 1, x1: x + 1, z0: z - 1, z1: z + 1 };
  return { cell: cellAt(x, z), ground, door: "pz", beside: 0 };
}

function walkMs({ from, to }: Track) {
  return Math.ceil(Math.abs(to.x - from.x) / pace) * stepMs;
}
/** Where a walk along the street stands, a step at a time. */
function walkAt(
  track: Track,
  now: number,
): { at: Point; share: number; stride?: number; heading?: number; next?: number } {
  const { from, to, startsAt } = track;
  const far = Math.abs(to.x - from.x);
  if (now >= startsAt + walkMs(track)) return { at: to, share: 1 };
  if (now < startsAt) return { at: from, share: 0, next: startsAt };
  const steps = Math.floor((now - startsAt) / stepMs);
  const stride = Math.min(far, steps * pace);
  const share = stride / far;
  return {
    at: {
      x: from.x + Math.sign(to.x - from.x) * stride,
      z: Math.round(from.z + (to.z - from.z) * share),
    },
    share,
    stride,
    heading: Math.sign(to.x - from.x) * 2 * eighthTurn,
    next: startsAt + (steps + 1) * stepMs,
  };
}

function still(value: number, at: number): Way {
  return { from: value, to: value, at };
}
/** A turn, an eighth at a time. */
function turnAt({ from, to, at }: Way, now: number): number {
  if (now < at) return from;
  const turned = (1 + Math.floor((now - at) / eighthMs)) * eighthTurn;
  return from + Math.sign(to - from) * Math.min(Math.abs(to - from), turned);
}
function nextTurn(turn: Way, now: number): number | undefined {
  if (turnAt(turn, now) === turn.to) return undefined;
  return now < turn.at
    ? turn.at
    : turn.at + (1 + Math.floor((now - turn.at) / eighthMs)) * eighthMs;
}
/** A step forward or back, a whole pixel at a time. */
function depthAt({ from, to, at }: Way, now: number): number {
  if (now < at) return from;
  return from + Math.round((to - from) * Math.min(1, (now - at) / stepAsideMs));
}
function nextDepth(depth: Way, now: number): number | undefined {
  if (depthAt(depth, now) === depth.to) return undefined;
  return now < depth.at ? depth.at : now + stepMs / 2;
}
