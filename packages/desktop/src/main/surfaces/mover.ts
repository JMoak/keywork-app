import type { Clock } from "../companion/companion.ts";
import {
  type Arriving,
  type Leaving,
  noStagecraft,
  type ScreenPoint,
  type ScreenRect,
  type SmallMoveName,
  type Spring,
  type Stagecraft,
  type Via,
} from "./channels.ts";
import type { Glider, GlideTrack, PlayTrack, Shapeable } from "./glide.ts";
import {
  type Journey,
  type Motion,
  mostPartsInAPlan,
  mostRolesInAPlay,
  mostWindowsInAGesture,
  type PanesHelper,
  type PlanPart,
  type Role,
  type Showing,
} from "./helper.ts";

export const helperPatienceMs = 250;
// Windows sizes a window while the call waits. Measured on 2026-11-22 with real panes at 60 Hz:
// growing on the way kept 62 updates a second with four panes and 56 with eight, and fell to 30
// with sixteen. Past this many panes changing size in one play, each takes its size at once.
export const mostPanesGrowingOnTheWay = 8;
// Measured on 2026-12-04 in the real app at 60 Hz: each pane growing on its way within a plan cost
// the mover 1.5 to 2.5 ms of the refresh, and eight overran it. Only the panes whose size changes
// most grow on the way; the rest take their size as they set off. A helper that draws scaled
// pictures moves a pane whose size changes as its picture and sizes the window once, unseen, so
// there every pane grows on its way.
export const mostPanesGrowingInAPlan = 3;
export const longestHelperGlideMs = 600_000;
// A spring is described by how long it feels; it is at rest within about half as long again, and
// one that bounces a little later still. The helper is given this many durations to say so.
export const springSettlesWithin = 3;
export const smallMovePatienceMs = 4_000;

// One body's part in an act: where it is left, its wait, its spring, and how it is first shown or
// how it leaves when it does. `landed` is told once its part is over, however it ended.
export interface StageTrack<Key> {
  readonly key: Key;
  readonly body: Shapeable;
  readonly to: ScreenRect;
  readonly delayMs: number;
  readonly spring: Spring;
  readonly arrive?: Arriving | undefined;
  readonly leave?: Leaving | undefined;
  readonly via?: Via | undefined;
  readonly fadeInMs?: number | undefined;
  readonly alwaysGrows?: boolean | undefined;
  readonly landed?: (() => void) | undefined;
  // Told when the helper stops in the middle of the act, which leaves opacity to the host again.
  readonly uncover?: (() => void) | undefined;
}

export interface StageMove<Key> {
  readonly key: Key;
  readonly name: SmallMoveName;
  readonly toward?: ScreenPoint | undefined;
  readonly strength?: number | undefined;
  readonly delayMs?: number | undefined;
}

export interface Stager<Key> extends Glider<Key> {
  craft(): Stagecraft;
  stage(
    parts: readonly StageTrack<Key>[],
    moves: readonly StageMove<Key>[],
    above?: boolean,
  ): Promise<void>;
}

export interface HelpedSeams<Key> {
  helper: PanesHelper;
  unaided: Glider<Key>;
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  windowOf(key: Key): string;
  pixelsOf(point: ScreenPoint): ScreenPoint;
  letGo(key: Key): void;
  stillThere?(key: Key): boolean;
  craftChanged?(): void;
}

export function helpedGlider<Key>(seams: HelpedSeams<Key>): Stager<Key> {
  const { helper, unaided, clock } = seams;
  const flights = new Map<number, Flight<Key>>();
  const gestures = new Map<number, Gesturing<Key>>();
  const lettingGo = new Map<Key, number>();
  const awaitedSyncs: Array<() => void> = [];
  let flown = 0;
  let syncsAsked = 0;
  let syncsAnswered = 0;

  // A stalled event loop fires a timer that is long due before it reads what the helper wrote
  // meanwhile, so silence counts only once it has outlasted a second wait.
  const overdue = (afterMs: number): (() => void) => {
    let timer = clock.setTimeout(() => {
      timer = clock.setTimeout(() => helper.lose("it stopped answering"), helperPatienceMs);
    }, afterMs + helperPatienceMs);
    return () => clock.clearTimeout(timer);
  };

  const land = (flight: Flight<Key>): void => {
    if (!flights.delete(flight.id)) return;
    flight.unwatch();
    flight.landed();
  };

  const flightOf = (key: Key): Flight<Key> | undefined =>
    [...flights.values()].find((flight) => flight.legs.has(key));

  const leave = (key: Key): Leg<Key> | undefined => {
    const flight = flightOf(key);
    const leg = flight?.legs.get(key);
    if (flight === undefined || leg === undefined) return undefined;
    flight.legs.delete(key);
    if (flight.legs.size === 0) land(flight);
    return leg;
  };

  // A move the helper had already issued can land after it is told to let a window go; only
  // its answer to the sync that follows says the window is the host's alone again.
  const holdUntilSynced = (key: Key): void => {
    if (!helper.inUse()) return;
    syncsAsked += 1;
    lettingGo.set(key, syncsAsked);
    awaitedSyncs.push(overdue(0));
    helper.sync();
  };

  const free = (key: Key): void => {
    lettingGo.delete(key);
    seams.letGo(key);
  };

  const endGesture = (gesture: Gesturing<Key>): void => {
    if (!gestures.delete(gesture.id)) return;
    gesture.unwatch();
    gesture.ended();
  };

  const stopGesturing = (key: Key): boolean => {
    const moving = [...gestures.values()].filter((gesture) => gesture.windows.delete(key));
    for (const gesture of moving) if (gesture.windows.size === 0) endGesture(gesture);
    return moving.length > 0;
  };

  const drop = (key: Key): void => {
    unaided.drop(key);
    const gesturing = stopGesturing(key);
    const leg = leave(key);
    if (leg === undefined && !gesturing) return;
    helper.release(leg?.window ?? seams.windowOf(key));
    holdUntilSynced(key);
  };

  const takeOff = (
    legs: Map<Key, Leg<Key>>,
    lastsMs: number,
    send: (id: number) => void,
  ): Promise<void> => {
    for (const key of legs.keys()) {
      unaided.drop(key);
      leave(key);
    }
    flown += 1;
    const id = flown;
    return new Promise((landed) => {
      const flight: Flight<Key> = {
        id,
        startedAt: clock.now(),
        durationMs: lastsMs,
        legs,
        landed,
        unwatch: overdue(lastsMs),
      };
      flights.set(flight.id, flight);
      send(flight.id);
    });
  };

  const fly = (tracks: readonly GlideTrack<Key>[], durationMs: number): Promise<void> => {
    if (tracks.length === 0) return Promise.resolve();
    const legs = new Map(tracks.map((track) => [track.key, legOf(track, seams)] as const));
    const journeys = [...legs.values()].flatMap((leg) => leg.journey ?? []);
    return takeOff(legs, durationMs, (id) => helper.glide(id, durationMs, journeys));
  };

  const stage = (tracks: readonly PlayTrack<Key>[]): Promise<void> => {
    if (tracks.length === 0) return Promise.resolve();
    const legs = new Map(tracks.map((track) => [track.key, partOf(track, seams)] as const));
    const roles = sizedForTheirNumber([...legs.values()].flatMap((leg) => leg.role ?? []));
    const lastsMs = Math.max(...roles.map((role) => role.delayMs + role.durationMs));
    return takeOff(legs, lastsMs, (id) => helper.play(id, roles));
  };

  // Without the helper an arrival stands in its seat at once, a leaving is over at once, and a
  // pane already out travels as a play does.
  const unaidedPart = (track: StageTrack<Key>, elapsedMs = 0): Promise<void> => {
    if (track.arrive !== undefined) takeShape(track);
    if (track.arrive !== undefined || track.leave !== undefined) {
      track.landed?.();
      return Promise.resolve();
    }
    const { key, body, to, delayMs } = track;
    const part = later({ key, body, to, delayMs, durationMs: travelMsOf(track) }, elapsedMs);
    return unaided.play([part]).then(() => track.landed?.());
  };

  const planned = (tracks: readonly StageTrack<Key>[], above: boolean): Promise<void> => {
    if (tracks.length === 0) return Promise.resolve();
    const legs = new Map(tracks.map((track) => [track.key, stageLegOf(track, seams)] as const));
    const planned = [...legs.values()].flatMap((leg) => leg.planned ?? []);
    const parts = helper.craft().scaled ? planned : plannedForTheirNumber(planned);
    const lastsMs = Math.max(...tracks.map(longestOf));
    return takeOff(legs, lastsMs, (id) => helper.plan(id, parts, above));
  };

  const gestured = (moves: readonly StageMove<Key>[]): Promise<void> => {
    if (moves.length === 0) return Promise.resolve();
    flown += 1;
    const id = flown;
    const motions = moves.map((move) => motionOf(move, seams));
    const lastsMs = Math.max(...moves.map((move) => move.delayMs ?? 0)) + smallMovePatienceMs;
    return new Promise((ended) => {
      gestures.set(id, {
        id,
        windows: new Map(moves.map((move, at) => [move.key, motions[at]?.window ?? ""] as const)),
        ended,
        unwatch: overdue(lastsMs),
      });
      helper.gesture(id, motions);
    });
  };

  const stageWhole = (
    tracks: readonly StageTrack<Key>[],
    moves: readonly StageMove<Key>[],
    above = false,
  ): Promise<void> => {
    if (!helper.inUse() || !helper.craft().wholeActs) {
      return Promise.all(tracks.map((track) => unaidedPart(track))).then(() => undefined);
    }
    const latest = [...new Map(tracks.map((track) => [track.key, track] as const)).values()];
    const ours = latest.filter((track) => !lettingGo.has(track.key));
    const theirs = latest.filter((track) => lettingGo.has(track.key));
    const free = moves.filter((move) => !lettingGo.has(move.key));
    return Promise.all([
      ...inLinesOf(mostPartsInAPlan, ours).map((line) => planned(line, above)),
      ...inLinesOf(mostWindowsInAGesture, free).map(gestured),
      ...theirs.map((track) => unaidedPart(track)),
    ]).then(() => undefined);
  };

  const withoutTheHelper = (leg: Leg<Key>, flight: Flight<Key>): Promise<void> => {
    const elapsed = clock.now() - flight.startedAt;
    if (leg.staged !== undefined) return unaidedPart(leg.staged, elapsed);
    if (leg.part !== undefined) return unaided.play([later(leg.part, elapsed)]);
    const left = Math.max(0, flight.durationMs - elapsed);
    return leg.track === undefined ? Promise.resolve() : unaided.run([leg.track], left);
  };

  // A mover that plays plans leaves a window it refuses out of the line and plays the rest, so
  // only that window is finished here.
  const finishedWithoutIt = (window: string): void => {
    for (const gesture of [...gestures.values()]) {
      for (const [key, held] of [...gesture.windows]) {
        if (held === window) gesture.windows.delete(key);
      }
      if (gesture.windows.size === 0) endGesture(gesture);
    }
    for (const flight of [...flights.values()]) {
      for (const [key, leg] of [...flight.legs]) {
        if (leg.window !== window) continue;
        flight.legs.delete(key);
        if (seams.stillThere?.(key) !== false) void withoutTheHelper(leg, flight);
      }
      if (flight.legs.size === 0) land(flight);
    }
  };

  // Whatever the helper had not finished is finished here: a glide with the time it had left,
  // and each part of a play with what is left of its own wait and of its own journey.
  const handOver = (flight: Flight<Key>): void => {
    flights.delete(flight.id);
    flight.unwatch();
    const elapsed = clock.now() - flight.startedAt;
    const legs = [...flight.legs.values()];
    const glides = legs.flatMap((leg) => leg.track ?? []);
    const parts = legs.flatMap((leg) => (leg.part === undefined ? [] : [later(leg.part, elapsed)]));
    const staged = legs.flatMap((leg) => leg.staged ?? []);
    for (const track of staged) track.uncover?.();
    const left = Math.max(0, flight.durationMs - elapsed);
    void Promise.all([
      unaided.run(glides, left),
      unaided.play(parts),
      ...staged.map((track) => unaidedPart(track, elapsed)),
    ]).then(flight.landed);
  };

  helper.watch({
    settled: (id) => {
      const gesture = gestures.get(id);
      if (gesture !== undefined) endGesture(gesture);
      const flight = flights.get(id);
      if (flight === undefined) return;
      const legs = [...flight.legs.values()];
      for (const leg of legs) leg.arrive();
      land(flight);
      for (const leg of legs) leg.staged?.landed?.();
    },
    refused: (window, reason) => {
      if (helper.craft().wholeActs) return finishedWithoutIt(window);
      const flying = [...flights.values()].some((flight) => carries(flight, window));
      if (flying) helper.retire(`it refused window ${window} (${reason})`);
    },
    greeted: () => seams.craftChanged?.(),
    synced: () => {
      syncsAnswered += 1;
      awaitedSyncs.shift()?.();
      for (const [key, sync] of [...lettingGo]) if (sync <= syncsAnswered) free(key);
    },
    retired: () => {
      for (const forget of awaitedSyncs.splice(0)) forget();
      for (const key of [...lettingGo.keys()]) free(key);
      for (const gesture of [...gestures.values()]) endGesture(gesture);
      for (const flight of [...flights.values()]) handOver(flight);
      seams.craftChanged?.();
    },
  });

  const gesturing = (key: Key): boolean =>
    [...gestures.values()].some((gesture) => gesture.windows.has(key));

  return {
    run: (tracks, durationMs) => {
      if (!helper.inUse()) return unaided.run(tracks, durationMs);
      const latest = [...new Map(tracks.map((track) => [track.key, track] as const)).values()];
      const held = latest.filter((track) => lettingGo.has(track.key));
      const ours = latest.filter((track) => !lettingGo.has(track.key));
      return Promise.all([unaided.run(held, durationMs), fly(ours, wholeMs(durationMs))]).then(
        () => undefined,
      );
    },
    play: (tracks) => {
      if (!helper.inUse()) return unaided.play(tracks);
      const latest = [...new Map(tracks.map((track) => [track.key, track] as const)).values()];
      const ours = latest.filter((track) => !lettingGo.has(track.key)).slice(0, mostRolesInAPlay);
      const theirs = latest.filter((track) => !ours.includes(track));
      return Promise.all([unaided.play(theirs), stage(ours)]).then(() => undefined);
    },
    craft: () => (helper.inUse() ? helper.craft() : noStagecraft),
    stage: stageWhole,
    gliding: (key) =>
      unaided.gliding(key) || flightOf(key) !== undefined || lettingGo.has(key) || gesturing(key),
    drop,
    stop: () => {
      for (const gesture of [...gestures.values()]) endGesture(gesture);
      for (const flight of [...flights.values()]) {
        for (const { window } of flight.legs.values()) helper.release(window);
        land(flight);
      }
      for (const forget of awaitedSyncs.splice(0)) forget();
      lettingGo.clear();
      unaided.stop();
    },
  };
}

// A leg is a glide's (a track and its journey), a play's (a part and its role) or an act's (a
// staged track and its planned part).
interface Leg<Key> {
  readonly window: string;
  readonly arrive: () => void;
  readonly track?: GlideTrack<Key>;
  readonly journey?: Journey;
  readonly part?: PlayTrack<Key>;
  readonly role?: Role;
  readonly staged?: StageTrack<Key>;
  readonly planned?: PlanPart;
}

interface Gesturing<Key> {
  readonly id: number;
  readonly windows: Map<Key, string>;
  readonly ended: () => void;
  readonly unwatch: () => void;
}

interface Flight<Key> {
  readonly id: number;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly legs: Map<Key, Leg<Key>>;
  readonly landed: () => void;
  readonly unwatch: () => void;
}

function legOf<Key>(track: GlideTrack<Key>, seams: HelpedSeams<Key>): Leg<Key> {
  const window = seams.windowOf(track.key);
  return {
    window,
    arrive: () => arrive(track),
    track,
    journey: {
      window,
      at: seams.pixelsOf(track.body.position()),
      to: seams.pixelsOf(track.to),
    },
  };
}

function partOf<Key>(track: PlayTrack<Key>, seams: HelpedSeams<Key>): Leg<Key> {
  const window = seams.windowOf(track.key);
  return {
    window,
    arrive: () => takeShape(track),
    part: track,
    role: {
      window,
      at: inPixels(track.body.frame(), seams),
      to: inPixels(track.to, seams),
      delayMs: wholeMs(track.delayMs),
      durationMs: wholeMs(track.durationMs),
    },
  };
}

function stageLegOf<Key>(track: StageTrack<Key>, seams: HelpedSeams<Key>): Leg<Key> {
  const window = seams.windowOf(track.key);
  const to = inPixels(track.to, seams);
  const pixelsPerUnit = track.to.height > 0 ? to.height / track.to.height : 1;
  return {
    window,
    arrive: () => {
      if (track.leave === undefined) takeShape(track);
    },
    staged: track,
    planned: {
      window,
      at: inPixels(track.body.frame(), seams),
      to,
      afterMs: wholeMs(track.delayMs),
      spring: { durationMs: wholeMs(track.spring.durationMs), bounce: track.spring.bounce },
      arrive:
        track.arrive === undefined ? undefined : showingOf(track.arrive, pixelsPerUnit, seams),
      leave: track.leave,
      via:
        track.via === undefined ? undefined : { ...track.via, at: inPixels(track.via.at, seams) },
      fadeInMs: track.fadeInMs,
      alwaysGrows: track.alwaysGrows,
    },
  };
}

function showingOf<Key>(arrive: Arriving, pixelsPerUnit: number, seams: HelpedSeams<Key>): Showing {
  switch (arrive.style) {
    case "glide":
    case "unfold":
      return { ...arrive, from: inPixels(arrive.from, seams) };
    case "lift":
      return { ...arrive, byPx: arrive.byPx * pixelsPerUnit };
    case "pop":
      return arrive;
  }
}

function motionOf<Key>(move: StageMove<Key>, seams: HelpedSeams<Key>): Motion {
  return {
    window: seams.windowOf(move.key),
    name: move.name,
    toward: move.toward === undefined ? undefined : seams.pixelsOf(move.toward),
    strength: move.strength,
    afterMs: move.delayMs,
  };
}

function longestOf<Key>(track: StageTrack<Key>): number {
  const { delayMs, arrive, leave, fadeInMs } = track;
  const fadeMs = Math.max(arrive?.fadeMs ?? 0, leave?.fadeMs ?? 0, fadeInMs ?? 0);
  return delayMs + Math.max(travelMsOf(track) * springSettlesWithin, fadeMs);
}

function travelMsOf<Key>({ spring, via }: StageTrack<Key>): number {
  return via === undefined ? spring.durationMs : via.thenMs + via.finishMs;
}

function inLinesOf<Item>(most: number, items: readonly Item[]): Item[][] {
  const lines = Math.ceil(items.length / most);
  return Array.from({ length: lines }, (_, line) => items.slice(line * most, (line + 1) * most));
}

// Both corners are converted, so a frame keeps its size in pixels on the display it stands on.
function inPixels<Key>(frame: ScreenRect, seams: HelpedSeams<Key>): ScreenRect {
  const corner = seams.pixelsOf(frame);
  const far = seams.pixelsOf({ x: frame.x + frame.width, y: frame.y + frame.height });
  return { x: corner.x, y: corner.y, width: far.x - corner.x, height: far.y - corner.y };
}

function sizedForTheirNumber(roles: readonly Role[]): Role[] {
  const changesSize = ({ at, to }: Role): boolean =>
    at.width !== to.width || at.height !== to.height;
  const sizeAtOnce = roles.filter(changesSize).length > mostPanesGrowingOnTheWay;
  return roles.map((role) => (sizeAtOnce && changesSize(role) ? { ...role, sizeAtOnce } : role));
}

// Only a pane already out grows on its way: one arriving has its size before it is seen, and
// one leaving keeps its own while its picture shrinks.
function plannedForTheirNumber(parts: readonly PlanPart[]): PlanPart[] {
  const grows = ({ at, to, arrive, leave, alwaysGrows }: PlanPart): boolean =>
    alwaysGrows !== true &&
    arrive === undefined &&
    leave === undefined &&
    (at.width !== to.width || at.height !== to.height);
  const growth = ({ at, to }: PlanPart): number =>
    Math.abs(to.width - at.width) + Math.abs(to.height - at.height);
  const growing = parts.filter(grows).toSorted((one, other) => growth(other) - growth(one));
  const onTheWay = new Set(growing.slice(0, mostPanesGrowingInAPlan));
  return parts.map((part) =>
    grows(part) && !onTheWay.has(part) ? { ...part, sizeAtOnce: true } : part,
  );
}

function later<Key>(part: PlayTrack<Key>, elapsedMs: number): PlayTrack<Key> {
  const delayMs = Math.max(0, part.delayMs - elapsedMs);
  const underWay = Math.max(0, elapsedMs - part.delayMs);
  return { ...part, delayMs, durationMs: Math.max(0, part.durationMs - underWay) };
}

function carries<Key>(flight: Flight<Key>, window: string): boolean {
  return [...flight.legs.values()].some((leg) => leg.window === window);
}

function takeShape<Key>(track: Pick<PlayTrack<Key>, "body" | "to">): void {
  const stands = track.body.frame();
  const { to } = track;
  const there =
    stands.x === to.x &&
    stands.y === to.y &&
    stands.width === to.width &&
    stands.height === to.height;
  if (!there) track.body.reshape(to);
}

function arrive<Key>(track: GlideTrack<Key>): void {
  const stands = track.body.position();
  if (stands.x !== track.to.x || stands.y !== track.to.y) track.body.moveTo(track.to);
}

function wholeMs(durationMs: number): number {
  return durationMs > 0 ? Math.min(Math.round(durationMs), longestHelperGlideMs) : 0;
}
