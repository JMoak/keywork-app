import type { TickScheduler } from "@keywork-app/client";
import type { FeedItem, Mood } from "@keywork-app/protocol";
import type { SmallMoveName } from "../surfaces/port.ts";
import type { Entered, Left } from "./entering.ts";
import {
  type Arriving,
  arrivalLastsMs,
  arrivingAs,
  feedMotion,
  playedFor,
  roomSpring,
  smallMoveAt,
  smallMoveLastsMs,
  startsApart,
  still,
} from "./moves.ts";
import {
  easeIn,
  easeTo,
  isMoving,
  jumpTo,
  type Moving,
  movingAt,
  pixels,
  springTo,
  stepTo,
} from "./moving.ts";
import { needsHim } from "./order.ts";

export interface PagePoint {
  readonly x: number;
  readonly y: number;
}

export interface FeedStageSeams {
  readonly tick: TickScheduler;
  now(): number;
  reducedMotion(): boolean;
  moodOf(item: FeedItem): Mood;
  comesFrom?(item: FeedItem): PagePoint | undefined;
}

// The motion of one list of items. The list is laid out by the page; the stage draws each item
// away from where the page put it and lets it come to rest there, so an item arrives in its
// creature's mood, the others make room on a spring, and a change of state plays its small move.
export interface FeedStage {
  hold(id: string, element: HTMLElement): () => void;
  entered(batch: readonly Entered[]): void;
  left(batch: readonly Left[]): void;
  laidOut(): void;
  pressed(id: string): void;
  released(id: string): void;
  gives(id: string): void;
  settle(): void;
  resting(): boolean;
  dispose(): void;
}

export const stageVariables = {
  shy: "--kw-feed-shy",
  ring: "--kw-feed-ring",
  pulse: "--kw-feed-pulse",
} as const;

export const stageAttributes = {
  riding: "data-riding",
  ghost: "data-ghost",
  flyer: "data-flyer",
} as const;

// Where the stage reads the layout and where it draws what the layout does not hold: the list's
// own element, which the items are placed in, a layer over it for what has left, and a layer
// over the whole page for an item on its way in from somewhere outside the list.
export interface FeedGrounds {
  list(): HTMLElement | undefined;
  ghosts(): HTMLElement | undefined;
  flyers?(): HTMLElement | undefined;
}

export function createFeedStage(grounds: FeedGrounds, seams: FeedStageSeams): FeedStage {
  const held = new Map<string, Standing>();
  const departed = new Map<string, Standing>();
  const ghosts = new Set<Standing>();
  const flyers = new Map<Standing, string>();
  const cues: Cue[] = [];
  let arrivals: Entered[] = [];
  let leavings: Left[] = [];
  let listWidth: number | undefined;
  let filled = false;
  let planned = false;
  let scheduled = false;
  let steppedAt = 0;
  let disposed = false;

  const plan = (): void => {
    if (planned || disposed) return;
    planned = true;
    queueMicrotask(() => {
      if (planned) settle();
    });
  };

  const settle = (): void => {
    planned = false;
    const ground = grounds.list();
    if (disposed || ground === undefined) return;
    const at = seams.now();
    const reduced = seams.reducedMotion();
    const resized = listWidth !== undefined && listWidth !== ground.clientWidth;
    listWidth = ground.clientWidth;
    const fresh = new Set<Standing>();
    const moved = new Set<Standing>();
    for (const standing of held.values()) {
      const was = standing.box;
      const box = boxOf(standing.element);
      standing.box = box;
      if (was === undefined) fresh.add(standing);
      else if (!reduced && !resized && makesRoom(standing, was, box)) moved.add(standing);
    }
    arrive(fresh, at, reduced);
    changeState(fresh, moved, at, reduced);
    leave(at, reduced);
    filled = true;
    arrivals = [];
    leavings = [];
    departed.clear();
    drawAll(at);
    wake();
  };

  const makesRoom = (standing: Standing, was: Box, box: Box): boolean => {
    const moved = was.top - box.top;
    const grew = box.height - was.height;
    if (moved !== 0) {
      standing.y.value += moved;
      springTo(standing.y, 0, roomSpring);
    }
    if (grew !== 0) {
      standing.shy.value += grew;
      springTo(standing.shy, 0, roomSpring);
    }
    return moved !== 0;
  };

  const arrive = (fresh: ReadonlySet<Standing>, at: number, reduced: boolean): void => {
    const announced = arrivals.flatMap((entered) => {
      const standing = held.get(entered.item.id);
      const arrives = playedFor(entered).plays === "arrival" || entered.why === "state";
      return standing !== undefined && fresh.has(standing) && arrives
        ? [{ standing, item: entered.item, arriving: arrivingOf(entered.item) }]
        : [];
    });
    const waits = startsApart(announced.map(({ arriving }) => arrivalLastsMs(arriving)));
    for (const [turn, { standing, item, arriving }] of announced.entries()) {
      jumpTo(standing.opacity, 0);
      const wait = waits[turn] ?? 0;
      const begins = (): void =>
        begin(standing, item, reduced ? { style: "plain" } : arriving, reduced);
      if (wait === 0) begins();
      else cue(at + wait, begins);
    }
    if (!filled) return;
    const told = new Set(announced.map(({ standing }) => standing));
    for (const standing of fresh) {
      if (told.has(standing)) continue;
      jumpTo(standing.opacity, 0);
      easeTo(standing.opacity, 1, feedMotion.unannounced.fadeMs, at);
    }
  };

  const arrivingOf = (item: FeedItem): Arriving =>
    arrivingAs(item, seams.moodOf(item), seams.comesFrom?.(item) !== undefined);

  const begin = (
    standing: Standing,
    item: FeedItem,
    arriving: Arriving,
    reduced: boolean,
  ): void => {
    const at = seams.now();
    const { lift, pop, unfold, plain, reducedFadeMs, breathesAfterMs } = feedMotion;
    standing.rides = true;
    cue(at + Math.max(arrivalLastsMs(arriving), roomSpring.durationMs), () => {
      standing.rides = false;
    });
    switch (arriving.style) {
      case "lift":
        jumpTo(standing.lift, lift.byPx);
        springTo(standing.lift, 0, arriving.spring);
        easeTo(standing.opacity, 1, lift.fadeMs, at);
        return;
      case "pop":
        jumpTo(standing.scale, pop.fromScale);
        springTo(standing.scale, 1, arriving.spring);
        easeTo(standing.opacity, 1, pop.fadeMs, at);
        return;
      case "unfold": {
        const from = seams.comesFrom?.(item);
        const centre = centreOnPage(standing.element);
        const flown = from === undefined ? standing : flyerFor(item.id, standing);
        if (from !== undefined) {
          jumpTo(flown.fx, from.x - centre.x);
          jumpTo(flown.fy, from.y - centre.y);
        }
        jumpTo(flown.scale, unfold.fromScale);
        springTo(flown.fx, 0, arriving.travel);
        springTo(flown.fy, 0, arriving.travel);
        springTo(flown.scale, 1, arriving.spring);
        easeTo(flown.opacity, 1, unfold.fadeMs, at);
        return;
      }
      case "plain":
        easeTo(standing.opacity, 1, reduced ? reducedFadeMs : plain.fadeMs, at);
        if (needsHim(item) && !reduced) cue(at + breathesAfterMs, () => play(standing, "breathe"));
    }
  };

  const flyerFor = (id: string, standing: Standing): Standing => {
    const layer = grounds.flyers?.();
    if (layer === undefined) return standing;
    const flyer = flyerOf(standing);
    layer.append(flyer.element);
    flyers.set(flyer, id);
    return flyer;
  };

  const land = (): void => {
    for (const [flyer, id] of flyers) {
      const standing = held.get(id);
      if (standing !== undefined && channelsOf(flyer).some(isMoving)) continue;
      flyer.element.remove();
      flyers.delete(flyer);
      if (standing !== undefined) jumpTo(standing.opacity, 1);
    }
  };

  const changeState = (
    fresh: ReadonlySet<Standing>,
    moved: ReadonlySet<Standing>,
    at: number,
    reduced: boolean,
  ): void => {
    for (const entered of arrivals) {
      const standing = held.get(entered.item.id);
      const played = playedFor(entered);
      if (standing === undefined || fresh.has(standing) || played.plays !== "state") continue;
      showRing(standing, needsHim(entered.item), at);
      if (reduced) dip(standing, at);
      else if (played.move !== undefined) playOnceInPlace(standing, played.move, moved, at);
    }
  };

  const playOnceInPlace = (
    standing: Standing,
    move: SmallMoveName,
    moved: ReadonlySet<Standing>,
    at: number,
  ): void => {
    if (!moved.has(standing)) {
      play(standing, move);
      return;
    }
    standing.rides = true;
    cue(at + roomSpring.durationMs, () => {
      standing.rides = false;
      play(standing, move);
    });
  };

  const showRing = (standing: Standing, shown: boolean, at: number): void => {
    const ring = standing.ring ?? movingAt(shown ? 0 : 1);
    standing.ring = ring;
    easeTo(ring, shown ? 1 : 0, feedMotion.ringFadeMs, at);
  };

  const dip = (standing: Standing, at: number): void => {
    jumpTo(standing.opacity, feedMotion.reducedDipTo);
    easeTo(standing.opacity, 1, feedMotion.reducedFadeMs, at);
  };

  const play = (standing: Standing, name: SmallMoveName): void => {
    standing.move = { name, since: seams.now() };
    wake();
  };

  const leave = (at: number, reduced: boolean): void => {
    const layer = grounds.ghosts();
    if (layer === undefined) return;
    const quietly = new Map(leavings.map((left) => [left.item.id, left.quietly]));
    for (const [id, standing] of departed) {
      if (held.has(id) || standing.box === undefined) continue;
      const ghost = ghostOf(standing, standing.box);
      layer.append(ghost.element);
      ghosts.add(ghost);
      const hisAct = quietly.get(id) === false;
      const { leaving, reducedFadeMs, unannounced } = feedMotion;
      const fadeMs = quietly.has(id) ? leaving.fadeMs : unannounced.fadeMs;
      easeTo(ghost.opacity, 0, reduced ? reducedFadeMs : fadeMs, at, easeIn);
      if (hisAct && !reduced) easeTo(ghost.scale, leaving.toScale, leaving.fadeMs, at, easeIn);
    }
  };

  const pressed = (id: string): void => {
    const standing = held.get(id);
    if (standing === undefined || standing.pressedAt !== undefined) return;
    const at = seams.now();
    standing.pressedAt = at;
    if (seams.reducedMotion()) dip(standing, at);
    else springTo(standing.give, feedMotion.give.toScale, feedMotion.give.in);
    wake();
  };

  const released = (id: string): void => {
    const standing = held.get(id);
    const since = standing?.pressedAt;
    if (standing === undefined || since === undefined) return;
    standing.pressedAt = undefined;
    cue(since + feedMotion.give.heldMs, () => springTo(standing.give, 1, feedMotion.givesBack));
    wake();
  };

  const cue = (at: number, run: () => void): void => {
    cues.push({ at, run });
  };

  const runCues = (at: number): void => {
    for (;;) {
      const due = cues.findIndex((waiting) => waiting.at <= at);
      if (due === -1) return;
      cues.splice(due, 1)[0]?.run();
    }
  };

  const wake = (): void => {
    if (scheduled || disposed || !busy()) return;
    scheduled = true;
    steppedAt = seams.now();
    seams.tick(frame);
  };

  const frame = (): void => {
    scheduled = false;
    if (disposed) return;
    const at = seams.now();
    const elapsed = Math.min(longestFrameMs, Math.max(0, at - steppedAt));
    steppedAt = at;
    runCues(at);
    for (const standing of everyone()) stepStanding(standing, at, elapsed);
    land();
    drawAll(at);
    for (const ghost of [...ghosts]) {
      if (ghost.opacity.value > 0) continue;
      ghost.element.remove();
      ghosts.delete(ghost);
    }
    if (!busy()) return;
    scheduled = true;
    seams.tick(frame);
  };

  const everyone = (): Standing[] => [...held.values(), ...ghosts, ...flyers.keys()];

  const busy = (): boolean =>
    cues.length > 0 || ghosts.size > 0 || flyers.size > 0 || everyone().some(inMotion);

  const drawAll = (at: number): void => {
    for (const standing of everyone()) draw(standing, at);
  };

  return {
    hold: (id, element) => {
      const standing = standingAt(element);
      held.set(id, standing);
      plan();
      return () => {
        if (held.get(id) !== standing) return;
        held.delete(id);
        departed.set(id, standing);
        plan();
      };
    },
    entered: (batch) => {
      arrivals = [...arrivals, ...batch];
      plan();
    },
    left: (batch) => {
      leavings = [...leavings, ...batch];
      plan();
    },
    laidOut: plan,
    pressed,
    released,
    gives: (id) => {
      pressed(id);
      released(id);
    },
    settle,
    resting: () => !planned && !busy(),
    dispose: () => {
      disposed = true;
      cues.length = 0;
      for (const drawn of [...ghosts, ...flyers.keys()]) drawn.element.remove();
      ghosts.clear();
      flyers.clear();
    },
  };
}

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

interface Standing {
  readonly element: HTMLElement;
  readonly y: Moving;
  readonly lift: Moving;
  readonly fx: Moving;
  readonly fy: Moving;
  readonly shy: Moving;
  readonly scale: Moving;
  readonly give: Moving;
  readonly opacity: Moving;
  ring: Moving | undefined;
  move: { readonly name: SmallMoveName; readonly since: number } | undefined;
  pressedAt: number | undefined;
  rides: boolean;
  box: Box | undefined;
  drawn: Drawn;
}

interface Drawn {
  transform: string;
  opacity: string;
  shy: string;
  ring: string;
  pulse: string;
  rides: boolean;
}

interface Cue {
  readonly at: number;
  run(): void;
}

const longestFrameMs = 64;

const nothingDrawn: Drawn = {
  transform: "",
  opacity: "",
  shy: "",
  ring: "",
  pulse: "",
  rides: false,
};

function standingAt(element: HTMLElement): Standing {
  return {
    element,
    y: movingAt(0, pixels),
    lift: movingAt(0, pixels),
    fx: movingAt(0, pixels),
    fy: movingAt(0, pixels),
    shy: movingAt(0, pixels),
    scale: movingAt(1),
    give: movingAt(1),
    opacity: movingAt(1),
    ring: undefined,
    move: undefined,
    pressedAt: undefined,
    rides: false,
    box: undefined,
    drawn: { ...nothingDrawn },
  };
}

function ghostOf(standing: Standing, box: Box): Standing {
  const element = likenessOf(standing.element);
  element.setAttribute(stageAttributes.ghost, "");
  Object.assign(element.style, {
    top: `${box.top}px`,
    left: `${box.left}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  return { ...standing, element, move: undefined, rides: false, drawn: { ...standing.drawn } };
}

// A likeness of an arriving item that the page lays out nowhere, drawn where the item will
// stand, so it can be seen on its way in from beyond what clips the list.
function flyerOf(standing: Standing): Standing {
  const rect = standing.element.getBoundingClientRect();
  const element = likenessOf(standing.element);
  element.setAttribute(stageAttributes.flyer, "");
  Object.assign(element.style, {
    transform: "",
    opacity: "0",
    top: `${rect.top}px`,
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
  return { ...standingAt(element), opacity: movingAt(0), drawn: { ...nothingDrawn, opacity: "0" } };
}

function likenessOf(original: HTMLElement): HTMLElement {
  const element = original.cloneNode(true) as HTMLElement;
  for (const named of [element, ...element.querySelectorAll("[id]")]) named.removeAttribute("id");
  element.setAttribute("aria-hidden", "true");
  element.inert = true;
  return element;
}

function boxOf(element: HTMLElement): Box {
  return {
    top: element.offsetTop,
    left: element.offsetLeft,
    width: element.offsetWidth,
    height: element.offsetHeight,
  };
}

function centreOnPage(element: HTMLElement): PagePoint {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function channelsOf(standing: Standing): Moving[] {
  const { y, lift, fx, fy, shy, scale, give, opacity, ring } = standing;
  return [y, lift, fx, fy, shy, scale, give, opacity, ...(ring === undefined ? [] : [ring])];
}

function inMotion(standing: Standing): boolean {
  return standing.move !== undefined || standing.rides || channelsOf(standing).some(isMoving);
}

function stepStanding(standing: Standing, at: number, elapsedMs: number): void {
  for (const channel of channelsOf(standing)) stepTo(channel, at, elapsedMs);
  if (standing.ring !== undefined && !isMoving(standing.ring)) standing.ring = undefined;
  const move = standing.move;
  if (move !== undefined && at - move.since > smallMoveLastsMs(move.name))
    standing.move = undefined;
}

function draw(standing: Standing, at: number): void {
  const { move, drawn, element } = standing;
  const offset =
    move === undefined
      ? still
      : smallMoveAt(move.name, (at - move.since) / smallMoveLastsMs(move.name));
  const across = standing.fx.value + offset.dx;
  const down = standing.y.value + standing.lift.value + standing.fy.value + offset.dy;
  const scale = standing.scale.value * standing.give.value * (1 + offset.swell);
  const next: Drawn = {
    transform:
      across === 0 && down === 0 && scale === 1
        ? ""
        : `translate3d(${rounded(across, 2)}px, ${rounded(down, 2)}px, 0) scale(${rounded(scale, 4)})`,
    opacity: standing.opacity.value >= 1 ? "" : String(rounded(standing.opacity.value, 3)),
    shy: standing.shy.value === 0 ? "" : `${rounded(standing.shy.value, 2)}px`,
    ring: standing.ring === undefined ? "" : String(rounded(standing.ring.value, 3)),
    pulse: offset.pulse === 0 ? "" : String(rounded(offset.pulse, 3)),
    rides: standing.rides,
  };
  if (next.transform !== drawn.transform) element.style.transform = next.transform;
  if (next.opacity !== drawn.opacity) element.style.opacity = next.opacity;
  if (next.shy !== drawn.shy) setVariable(element, stageVariables.shy, next.shy);
  if (next.ring !== drawn.ring) setVariable(element, stageVariables.ring, next.ring);
  if (next.pulse !== drawn.pulse) setVariable(element, stageVariables.pulse, next.pulse);
  if (next.rides !== drawn.rides) element.toggleAttribute(stageAttributes.riding, next.rides);
  standing.drawn = next;
}

function setVariable(element: HTMLElement, name: string, value: string): void {
  if (value === "") element.style.removeProperty(name);
  else element.style.setProperty(name, value);
}

function rounded(value: number, places: number): number {
  const grain = 10 ** places;
  return Math.round(value * grain) / grain;
}
