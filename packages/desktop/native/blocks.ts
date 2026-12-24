import { type ConsoleClient, honourKey } from "@keywork-app/client";
import { type FeedItem, isServedRefusal } from "@keywork-app/protocol";
import {
  type Appearance,
  type ArtOffset,
  axesOf,
  type BlockWorld,
  blockScene,
  type Camera,
  changesBetween,
  critterOf,
  drawList,
  eighthTurn,
  type FacedStand,
  type FigureName,
  figureNames,
  figureReach,
  inOrderOfFounding,
  type Kit,
  kits,
  type Land,
  landsOf,
  type MarketNow,
  mapScene,
  moves,
  nextTradeStep,
  noLands,
  projectSitesOf,
  type Ring,
  raisedEye,
  restCamera,
  ringOver,
  risingCells,
  roadsInUse,
  type Stance,
  type Standing,
  type SystemColours,
  shelvesAt,
  smokeAfterMs,
  standingFor,
  type TownChange,
  tallyOf,
  tickMs,
  type View,
  windowFades,
  withModelLenders,
} from "../../habitat/src/block/index.ts";
import { staleAfter } from "../../habitat/src/creature/semantic.ts";
import {
  type CreatureReading,
  coldStart,
  createCreature,
  poseOf,
  quietContext,
  type Semantic,
  step,
  withCreatures,
} from "../../habitat/src/index.ts";
import { creatureIds } from "../../habitat/src/skins/index.ts";
import { newestFirst } from "../../ui/src/feed/order.ts";
import { censusSchema } from "../../ui/src/panes/parcels/wire.ts";
import { glideAt, nextGlideStep } from "../../ui/src/panes/stead/block/glide.ts";
import { createLife, nextOffsetChange, seedOf } from "../../ui/src/panes/stead/block/life.ts";
import {
  ambientOf,
  earliest,
  nextDrawnChange,
  strideMs,
} from "../../ui/src/panes/stead/block/next-frame.ts";
import { createPacing } from "../../ui/src/panes/stead/block/paced.ts";
import {
  arrivalRing,
  whereItHappened,
  withFiguresMoved,
} from "../../ui/src/panes/stead/block/scene-motion.ts";
import { worldStandingOf } from "../../ui/src/panes/stead/block/standing.ts";
import { freshMs } from "../../ui/src/panes/stead/block/transition.ts";
import { createTroupe } from "../../ui/src/panes/stead/block/troupe.ts";
import { figureMoveAt, moveOfState } from "../../ui/src/small-stead/figure-moves.ts";
import { markedWorkOf } from "../../ui/src/small-stead/mark-art.ts";
import type { Doings } from "./doings.ts";
import { hatches, hatchingFrame, onlyThese } from "./hatching.ts";
import { marketNow, plansOfStalls } from "./market.ts";
import {
  edgeMarksOf,
  frontFigure,
  type PictureRecord,
  packTown,
  type Since,
  type Stage,
  townView,
} from "./picture.ts";
import type { Snapshot } from "./source.ts";
import type { Contact } from "./town.ts";

interface Arrival {
  id: number;
  change: TownChange;
  ring: Ring;
  started: number;
}

interface LastScene {
  model: BlockWorld;
  view: View;
  kit: Kit;
  appearance: Appearance;
  honours: ReadonlySet<string>;
  arrival: Arrival | undefined;
}

const lastScenes = new WeakMap<object, LastScene>();
let arrivalId = 0;

function townMotion(order: string[], started: number, offsetMinutes: number) {
  const stances: Record<string, Stance> = {};
  return {
    started,
    stances,
    windows: windowFades(),
    entered: new Map<string, number>(),
    troupe: createTroupe(),
    residents: order.map((slug) =>
      createCreature(slug, started, { place: "bench", offsetMinutes }),
    ),
    origin: undefined as number | undefined,
    lastStep: undefined as number | undefined,
    generation: 0,
    life: createLife(),
    pacing: createPacing(),
    /** Who stood asking at the porch as the town last read the feed, and what it read of them. */
    asking: new Map<string, CreatureReading>(),
  };
}

/** An answered asker stays at the porch to nod this long after it heard the answer. */
export const answerNodMs = 1_000;

export type TownHistory = WeakMap<readonly Contact[], ReturnType<typeof townMotion>>;
const motionHistory: TownHistory = new WeakMap();

/**
 * Draws the town for the shell's requests. A request names its serial and the serial of the
 * picture the window holds (`base`); when that is one this stage sent and little changed, only the
 * changed areas go.
 */
export function townStage(
  people: readonly Contact[],
  snapshot: Snapshot,
  doings?: Doings,
): TownStage {
  const frame = townFrames(people, snapshot, Date.now(), motionHistory, doings);
  const sent = new Map<number, PictureRecord>();
  const stage: TownStage = async (
    request: readonly number[],
    serial = 0,
    base = 0,
    ahead = 1,
    glide = -1,
    later?: (picture: Ahead) => void,
  ): Promise<string> => {
    const first = request[7] ?? 0;
    const out: Ahead[] = [];
    let held = base ? sent.get(base) : undefined;
    let heldKey = base;
    let at = first;
    for (let k = 0; k < Math.max(1, Math.min(aheadLimit, ahead)); k++) {
      const turning = glide >= 0 ? glideOf(request, glide + (at - first)) : undefined;
      const shaped = request.map((n, i) =>
        i === 7
          ? at
          : i === 2 && turning
            ? turning.at.turn
            : i === 3 && turning
              ? turning.at.eye
              : n,
      );
      let drawn = await frame(shaped);
      if (turning?.next !== undefined)
        drawn = { ...drawn, dueAt: earliest(drawn.clock, drawn.dueAt, drawn.clock + turning.next) };
      const packed = drawTown(drawn, held && { serial: heldKey, record: held });
      const key = serial * aheadLimit + k;
      if (serial) sent.set(key, packed.record);
      out.push({ hex: packed.hex, at, turn: shaped[2] ?? 0, eye: shaped[3] ?? 0 });
      // Pictures ahead while the town turns or plays only its own clock, within the horizon.
      if (!(drawn.foreseen || turning?.next !== undefined) || drawn.dueAt === undefined) break;
      const next = at + Math.max(1, Math.ceil(drawn.dueAt - drawn.clock));
      if (next - first > aheadHorizonMs) break;
      at = next;
      held = packed.record;
      heldKey = key;
    }
    for (const old of sent.keys()) if (sent.size > aheadLimit + 3) sent.delete(old);
    for (const picture of out.slice(1)) later?.(picture);
    return out[0]?.hex ?? "";
  };
  stage.street = frame.street;
  return stage;
}

/** Draws the town for the window's requests, and says who lives along its street. */
export interface TownStage {
  (
    request: readonly number[],
    serial?: number,
    base?: number,
    ahead?: number,
    glide?: number,
    later?: (picture: Ahead) => void,
  ): Promise<string>;
  /** The residents' places in the roster from the street's left to its right, once drawn. */
  street?: () => readonly number[] | undefined;
}

/** A picture drawn ahead, for the window's elapsed time `at`, with the turn and eye it shows. */
export interface Ahead {
  readonly hex: string;
  readonly at: number;
  readonly turn: number;
  readonly eye: number;
}

// At most this many pictures for one request, and none further off than the horizon.
export const aheadLimit = 64;
const aheadHorizonMs = 2_000;

/**
 * A turn begun `since` ms ago, from the request's turn and eye toward its rest pose: where it
 * stands and how long until its next step.
 */
export function glideOf(request: readonly number[], since: number) {
  const from = { turn: request[2] ?? 0, eye: request[3] ?? 0 };
  const to = { turn: request[11] ?? from.turn, eye: request[12] ?? from.eye };
  const next = nextGlideStep(from, to, since);
  return { at: glideAt(from, to, since), next: next === undefined ? undefined : next - since };
}

/** One picture of the town: what stands in it, where he looks from and when it next changes. */
export interface TownFrame {
  readonly foreseen: boolean;
  readonly town: BlockWorld;
  readonly view: View;
  readonly offsets: ReadonlyMap<string, ArtOffset>;
  readonly dueAt: number | undefined;
  readonly clock: number;
  readonly pacing: ReturnType<typeof createPacing> | undefined;
  readonly paceKey: string;
  readonly chosen: string | undefined;
  readonly reach: number;
  readonly figure:
    | {
        readonly town: BlockWorld;
        readonly standing: ReadonlyMap<string, FacedStand>;
        readonly offset: ArtOffset | undefined;
      }
    | undefined;
  readonly arrival: (Arrival & { readonly elapsed: number }) | undefined;
  /** The town's own time for what moves in it; unset when it stands still. */
  readonly at: number | undefined;
  readonly camera: Camera;
  readonly rest: Camera;
  readonly kit: Kit;
  readonly appearance: Appearance;
  readonly tick: number;
  readonly ambient: number;
  readonly mode: number;
  readonly stage: Stage;
  readonly standing: ReadonlyMap<string, FacedStand> | undefined;
  readonly focus: string | undefined;
  readonly marks: ReadonlyMap<string, FeedItem["state"]>;
  /** Set while he picks a creature: who takes a press, and the line it is known by. */
  readonly says?: ReadonlyMap<string, string>;
}

// The column a resident's large figure takes in the creature block: as far as its own frames reach.
function reachOf(town: BlockWorld, slug: string) {
  const member = town.cast.find((one) => one.slug === slug);
  const name = member && critterOf(member.parts)?.figure.name;
  const figure = figureNames.find((one): one is FigureName => one === name);
  return figure ? figureReach(figure) : 0;
}

export function paintTown(frame: TownFrame) {
  return drawTown(frame).hex;
}

export function drawTown(frame: TownFrame, since?: Since) {
  const { town, camera, kit, appearance, tick, mode, stage, standing } = frame;
  const view = townView(town, camera, stage);
  const drawn = drawList(town, camera, view, tick, kit.colours[appearance].haze, {
    focus: frame.focus,
    standing,
    now: frame.at,
    lifts: frame.arrival ? risingCells(frame.arrival.change, frame.arrival.elapsed) : undefined,
    ambient: frame.ambient,
  });
  const moved = withFiguresMoved(drawn, frame.offsets);
  // A figure thrown further than a stride (up a porch step, set down at a door) is eased there.
  const paced =
    frame.pacing && frame.at !== undefined
      ? frame.pacing.at(moved, frame.paceKey, frame.at)
      : { offsets: new Map<string, ArtOffset>(), next: undefined };
  const placed = withFiguresMoved(moved, paced.offsets);
  const list = frame.says ? onlyThese(placed, frame.says) : placed;
  const at = frame.clock;
  const next = earliest(at, frame.dueAt, paced.next);
  return packTown(
    list,
    kit,
    appearance,
    tick,
    mode,
    stage,
    next === undefined ? 0 : Math.min(600_000, Math.max(1, Math.ceil(next - at))),
    frame.arrival,
    edgeMarksOf(list, frame.marks, stage.width),
    frame.chosen && frame.figure
      ? frontFigure(
          frame.figure.town,
          frame.figure.standing,
          frame.chosen,
          frame.reach,
          frame.at,
          tick,
          frame.figure.offset,
        )
      : undefined,
    since,
  );
}

export function townFrames(
  people: readonly Contact[],
  snapshot: Snapshot,
  now = Date.now(),
  history: TownHistory = new WeakMap(),
  doings?: Doings,
  /** Whether the light is on for one who has just moved in and has nothing to do yet. */
  lit?: () => boolean,
) {
  const sample = people.some((p) => p.example);
  const creatures = people.map((person, i) => ({
    slug: `r${i}`,
    name: person.name,
    skin: creatureIds[person.skin] ?? "cairn",
    seed: person.seed ?? i,
  }));
  // Where each creature's loops start: from its own key, so no two creatures move in step.
  const phases = new Map(people.map((person, i) => [`r${i}`, seedOf(person.key)]));
  const residentKeys = new Map(people.map((person, i) => [`r${i}`, person.key]));
  const atStart = new Date(now).toISOString();
  const state = creatures.reduce(
    (held, creature, i) => withCreatures(held, [creature], people[i]?.created ?? atStart),
    coldStart({ at: atStart, sessions: [] }),
  );
  const items = newestFirst(snapshot.items.slice(0, 500));
  const welcomed = lit ?? (() => people.length === 1 && !items.length && !!doings?.hatching?.went);
  // Each creature's mark: the state of its newest item on the feed, as the small stead marks it.
  const marked = markedWorkOf(items).ofCreature;
  const marks = new Map<string, FeedItem["state"]>(
    people.flatMap((person, i) => {
      const item = marked.get(sample ? person.name : person.slug);
      return item ? [[`r${i}`, item.state] as const] : [];
    }),
  );
  let readings: Record<string, CreatureReading> = {};
  const titles: Record<string, string> = {};
  const lastActivity: Record<string, number> = {};
  const workingSince: Record<string, number> = {};
  const delivered: Record<string, number> = {};
  const slugOf = new Map(people.map((person, i) => [person.key, `r${i}`]));
  const order = creatures.map((c) => c.slug);
  const timeline = history.get(people) ?? townMotion(order, now, state.house.offsetMinutes);
  history.set(people, timeline);
  let readRevision = doings?.revision ?? 0;
  // An asker the feed no longer shows asking, answered a moment ago: it nods at the porch first,
  // and walks home once the nod is over.
  let nodsUntil: number | undefined;
  read();
  function read(at = now) {
    readings = {};
    nodsUntil = undefined;
    for (const [i, p] of people.entries()) {
      const key = `r${i}`;
      const work = items.filter((item) => item.creature === (sample ? p.name : p.slug));
      lastActivity[key] = Math.max(
        ...work.map((item) => Date.parse(item.stateAt)).filter(Number.isFinite),
      );
      const active = work.filter((item) => item.putAwayAt === null);
      const pending = active.filter((item) => item.state === "delivered" && item.openedAt === null);
      const ongoing = active.filter((item) => item.state === "working" && !item.stale);
      const started = Math.min(
        ...ongoing.map((item) => Date.parse(item.stateAt)).filter(Number.isFinite),
      );
      if (Number.isFinite(started)) workingSince[key] = started;
      const count = work.filter((item) => item.state === "delivered").length;
      delivered[key] = sample ? ([3, 3, 1][i] ?? count) : count;
      const item =
        active.find((item) => item.state === "needs-you") ??
        ongoing[0] ??
        active.find((item) => !item.stale);
      if (item?.title) titles[key] = item.title;
      const since = Date.parse(item?.stateAt ?? "");
      const back =
        item?.state === "delivered" &&
        item.openedAt === null &&
        item.session !== null &&
        now < since + staleAfter.back;
      const pose = back ? "back" : activity(item?.state);
      // The tool at hand and a stumble, as the reader heard them in the open conversation.
      const held = pose === "working" ? doings?.tools.get(p.key) : undefined;
      const stumbled = pose === "working" ? doings?.stumbles.get(p.key) : undefined;
      readings[key] = {
        state: pose,
        carrier:
          item?.session && Number.isFinite(since)
            ? {
                thread: item.session,
                state: pose,
                since,
                staleAt: back ? since + staleAfter.back : undefined,
                tool: held
                  ? {
                      callId: `${held.name}@${held.since}`,
                      name: held.name,
                      since: new Date(held.since).toISOString(),
                    }
                  : undefined,
                stumbledAt:
                  stumbled !== undefined && stumbled >= since
                    ? new Date(stumbled).toISOString()
                    : undefined,
                repair: undefined,
                asks: pose === "porch" ? 1 : 0,
                back: back
                  ? {
                      at: item.stateAt,
                      preview: item.line?.text ?? "",
                      report: undefined,
                      crate: item.delivery !== null,
                    }
                  : undefined,
              }
            : undefined,
        lamps: ongoing.length,
        lanterns: 0,
        crates: Math.min(3, pending.length),
        notes: 0,
        asks: pose === "porch" ? 1 : 0,
      };
      const asked = timeline.asking.get(key);
      const answered = doings?.heard.find((heard) => heard.key === p.key)?.at;
      if (pose !== "porch" && asked && answered !== undefined && at < answered + answerNodMs) {
        readings[key] = asked;
        nodsUntil = Math.min(nodsUntil ?? Infinity, answered + answerNodMs);
      }
    }
    timeline.asking = new Map(
      Object.entries(readings).filter(([, reading]) => reading.state === "porch"),
    );
  }
  const mills = sample
    ? {
        mill: {
          id: "mill",
          parcel: "house",
          name: "Town mill",
          loaded: ["sample"],
          busy: true,
          builtAt: new Date(now).toISOString(),
        },
      }
    : state.mills;
  const landmarks = sample
    ? (["tree", "weathervane", "well"] as const).map((kind) => ({
        kind,
        creature: undefined,
        at: state.creatures.r0?.workshop.raisedAt ?? new Date(now).toISOString(),
        evidence: "Offline sample",
      }))
    : state.landmarks;
  const world = { ...state, landmarks, mills, storehouse: { ...state.storehouse, delivered } };
  const generation = ++timeline.generation;
  const owner = snapshot.live ?? timeline;
  const stateKey = (item: FeedItem) => `${item.id}\n${item.stateAt}`;
  timeline.entered = new Map(
    items.map((item) => {
      const key = stateKey(item);
      return [
        key,
        timeline.entered.get(key) ?? (generation === 1 ? Date.parse(item.stateAt) : now),
      ];
    }),
  );
  const gestures = people.flatMap((person, i) => {
    const item = items.find((row) => row.creature === (sample ? person.name : person.slug));
    if (!item) return [];
    const since = timeline.entered.get(stateKey(item)) ?? Date.parse(item.stateAt);
    const move = moveOfState[item.state];
    return move && Number.isFinite(since) ? [{ slug: `r${i}`, move, since }] : [];
  });
  const { troupe, residents, stances, windows } = timeline;
  function liveAt(elapsed: number) {
    timeline.origin ??= elapsed;
    const at = Math.max(now, timeline.started + Math.max(0, elapsed - timeline.origin));
    if (timeline.lastStep === undefined || at >= timeline.lastStep + tickMs) stepResidents(at);
    return at;
  }
  // Each idle resident's own life (sitting, napping) steps forward; true when a stance changed.
  function stepResidents(at: number) {
    let changed = false;
    for (const [index, before] of residents.entries()) {
      if (readings[before.slug]?.state !== "idle") continue;
      const next = step(before, world, at, quietContext);
      residents[index] = next;
      const clip = next.body.clip.name;
      const stance = clip === "sit" || clip === "nap" ? clip : "idle";
      if ((stances[next.slug] ?? "idle") !== stance) {
        stances[next.slug] = stance;
        current = undefined;
        changed = true;
      }
    }
    timeline.lastStep = at;
    return changed;
  }
  // The reader steps those lives itself when they are due, and wakes the window only when one
  // changes how a creature stands: a settled town costs the window nothing in between.
  let simTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleLives(at: number) {
    clearTimeout(simTimer);
    if (!doings) return;
    const wake = earliest(
      at,
      ...residents.map((resident) =>
        readings[resident.slug]?.state === "idle"
          ? poseOf(resident, { reducedMotion: true, tier: "ambient" }).nextWakeAt
          : undefined,
      ),
    );
    if (wake === undefined) return;
    const offset = at - Date.now();
    simTimer = setTimeout(
      () => {
        if (generation !== timeline.generation) return;
        const later = Date.now() + offset;
        if (stepResidents(later)) doings.wake();
        else scheduleLives(later);
      },
      Math.max(1, wake - at),
    );
    (simTimer as { unref?: () => void }).unref?.();
  }
  let current:
    | {
        kit: Kit;
        appearance: Appearance;
        lit: boolean;
        town: BlockWorld;
        opening?: BlockWorld;
        map?: BlockWorld;
      }
    | undefined;
  let lands = sample ? sampleLands() : landsOf(undefined, noLands);
  let census: Promise<void> | undefined;
  function readLands() {
    if (!snapshot.census || census) return;
    const client: Partial<ConsoleClient> | undefined = snapshot.live;
    census = Promise.all([snapshot.census(), client?.models?.().catch(() => undefined)])
      .then(([answer, inventory]) => {
        const parsed = censusSchema.safeParse(answer);
        if (!parsed.success) return;
        lands = withModelLenders(
          landsOf({ ...parsed.data, peers: parsed.data.peers.slice(0, 32) }, noLands),
          inventory && !isServedRefusal(inventory) ? inventory : undefined,
        );
        if (current) delete current.map;
      })
      .catch(() => {});
  }
  let nextSmoke = 0;
  let details: Awaited<ReturnType<typeof townDetails>> | undefined;
  let readingDetails: Promise<void> | undefined;
  function readDetails() {
    if (!snapshot.live || sample || !people.length) return;
    readingDetails ??= townDetails(snapshot.live, people, now).then((found) => {
      details = found;
      current = undefined;
    });
    return readingDetails;
  }
  // The market the town shows. The scene is built again only when a shelf, a line of words or what
  // is on its way changes, and not for the frames in between.
  let shop: { key: string; at: number; market: MarketNow } | undefined;
  function openShop(at: number, still: boolean) {
    const plans = doings?.market;
    const market = plans && marketNow(plans, at, { still });
    const key = market ? JSON.stringify([market, shelvesAt(market, at)]) : "";
    if (key === (shop?.key ?? "")) return;
    current = undefined;
    shop = market && {
      key,
      at,
      market: {
        ...market,
        sales: market.sales?.flatMap((sale) => {
          const to = slugOf.get(sale.to);
          return to ? [{ ...sale, to }] : [];
        }),
      },
    };
  }
  function scene(kit: Kit, appearance: Appearance, map: boolean, opening: boolean) {
    const at = timeline.lastStep ?? now;
    if (at >= nextSmoke) {
      current = undefined;
      nextSmoke = Math.min(
        ...Object.values(workingSince)
          .map((start) => start + smokeAfterMs)
          .filter((due) => due > at),
      );
    }
    const lit = welcomed();
    if (
      !current ||
      current.kit !== kit ||
      current.appearance !== appearance ||
      current.lit !== lit
    ) {
      const options = {
        kit,
        appearance,
        now: Math.max(at, shop?.at ?? 0),
        market: shop?.market,
        workingSince,
        lastActivity,
        order,
        ...details,
        stances,
        readings,
        titles,
        clockOffsetMinutes: -new Date(now).getTimezoneOffset(),
        ...(sample
          ? {
              temperaments: { r0: "calm", r1: "eager", r2: "playful" },
              partnerships: [
                { between: ["r0", "r1"], grade: 3 },
                { between: ["r1", "r2"], grade: 2 },
              ],
              decorations: {
                r0: { banner: 2, garland: true, star: true },
                r1: { banner: 1, garland: true, star: false },
              },
              tools: { r0: 3, r1: 2, r2: 1 },
              projects: {
                r0: [{ id: "garden", floors: 2, lit: !!readings.r0?.lamps, conversations: 6 }],
                r1: [
                  { id: "brief", floors: 1, lit: !!readings.r1?.lamps, spot: 1, conversations: 4 },
                ],
                r2: [{ id: "tickets", floors: 1, lit: !!readings.r2?.lamps, spot: 1 }],
              },
            }
          : {}),
      } satisfies Parameters<typeof blockScene>[1];
      const { cast, ...town } = blockScene(world, options).world;
      const built = lit
        ? { ...blockScene(world, { ...options, workingSince: { r0: options.now } }).world, cast }
        : { ...town, cast };
      current = sample
        ? {
            ...{ kit, appearance, lit },
            town: sampleStaging(built, false),
            opening: sampleStaging(built, true),
          }
        : { kit, appearance, lit, town: built };
    }
    if (!map) return opening && current.opening ? current.opening : current.town;
    current.map ??= mapScene({ kit, appearance, town: current.town, lands }).world;
    return current.map;
  }
  function street() {
    const town = current?.town;
    if (!town) return undefined;
    return order
      .flatMap((slug, index) => {
        const at = whereItHappened(town, slug);
        return at ? [{ index, at }] : [];
      })
      .sort((a, b) => a.at.x - b.at.x || a.at.z - b.at.z)
      .map(({ index }) => index);
  }
  const draw = async (request: readonly number[]): Promise<TownFrame> => {
    if (doings && hatches(doings, people.length)) {
      const before = lastScenes.get(owner);
      lastScenes.delete(owner);
      return hatchingFrame(doings, request, townFrames, before);
    }
    const [width = 0, height = 0, turn = 0, lift = 0, mode = 0, style = 0, light = 0, elapsed = 0] =
      request;
    const [
      room = height,
      skyWidth = width,
      skyHeight = height,
      facing = turn,
      eye = lift,
      motion = 1,
      greeted = 0,
      steps = 0,
      chosen = 0,
      contrast = 0,
      canvas = 0,
      text = 0,
      highlight = 0,
      gray = 0,
    ] = request.slice(8);
    const kit = kits[style];
    if (
      !kit ||
      (request.length === 22
        ? contrast !== 1 || request.slice(18).some((colour) => colour > 0xffffff)
        : request.length !== 8 && request.length !== 16 && request.length !== 17) ||
      chosen > people.length ||
      greeted > people.length ||
      steps > 4 ||
      room < 1 ||
      room > height ||
      skyWidth < width ||
      skyWidth > 8192 ||
      skyHeight < height ||
      skyHeight > 8192 ||
      facing > 4000 ||
      eye > 1000 ||
      motion > 2 ||
      !request.every((n) => Number.isSafeInteger(n) && n >= 0) ||
      width < 1 ||
      height < 1 ||
      width * height > 16_000_000 ||
      turn > 4000 ||
      lift > 1000 ||
      mode > 2 ||
      light > 1 ||
      elapsed > 4294967295
    )
      throw new Error("Invalid town camera");
    const appearance: Appearance = light === 1 ? "day" : "night";
    if (snapshot.live && !details) await readDetails();
    if (mode === 1) {
      readLands();
      await census;
    }
    if (generation !== timeline.generation) throw new Error("Superseded town");
    // Motion 1 plays the town with the window in front, 2 with it behind: the ambient art slows.
    const animate = motion !== 0 && mode === 0;
    const at = motion && mode !== 2 ? liveAt(elapsed) : now;
    if (
      (doings && doings.revision !== readRevision) ||
      (nodsUntil !== undefined && at >= nodsUntil)
    ) {
      readRevision = doings?.revision ?? 0;
      read(at);
      current = undefined;
    }
    openShop(at, !animate);
    const model = scene(kit, appearance, mode !== 0, facing === 500 && eye === 1000);
    const camera =
      mode === 0 ? restCamera(turn / 1000, (raisedEye * lift) / 1000) : restCamera(0, 0);
    const rest = restCamera(facing / 1000, (raisedEye * eye) / 1000);
    const town = mode === 0 ? windows.frame(troupe.town(model, at, !animate), at, !animate) : model;
    const tick = motion ? Math.floor(at / tickMs) : 0;
    const ambient = motion ? ambientOf(at, motion === 1) : { tick: 0, ms: tickMs };
    const forced: SystemColours | undefined = contrast
      ? {
          Canvas: rgb(canvas),
          CanvasText: rgb(text),
          Highlight: rgb(highlight),
          GrayText: rgb(gray),
        }
      : undefined;
    const stalls = doings?.market && plansOfStalls(doings.market);
    const stage = { width, height, room, skyWidth, skyHeight, residentKeys, stalls, forced };
    const standing =
      mode === 0
        ? troupe.standing(town, rest, at, !animate, townView(town, rest, stage).scale)
        : undefined;
    const resident = order[greeted - 1];
    const greets =
      animate &&
      resident !== undefined &&
      steps !== 0 &&
      readings[resident]?.state === "idle" &&
      stances[resident] !== "nap";
    const glance =
      greets && resident && turn === facing && lift === eye && standing
        ? lookUp(standing, resident, rest.angle, steps)
        : standing;
    // Each creature's life between the facts: rest, listening, nods, the tool at hand, the asker
    // at the porch and a reply's greeting.
    const keyed = <T>(map: ReadonlyMap<string, T> | undefined) =>
      new Map(
        [...(map ?? [])].flatMap(([key, value]) => {
          const slug = slugOf.get(key);
          return slug ? [[slug, value] as const] : [];
        }),
      );
    const draft = doings?.draft;
    const listener = draft && slugOf.get(draft.key);
    const living = {
      seeds: phases,
      listening: listener ? { slug: listener, since: draft.since, until: draft.until } : undefined,
      heard: (doings?.heard ?? []).flatMap(({ key, at: heard }) => {
        const slug = slugOf.get(key);
        return slug ? [{ slug, at: heard }] : [];
      }),
      tools: keyed(doings?.tools),
      replies: keyed(doings?.replies),
      reduced: !animate,
    };
    const lived =
      mode === 0 && standing
        ? timeline.life.at(town, glance ?? standing, at, {
            ...living,
            toward: camera.angle,
            eye: axesOf(camera),
          })
        : undefined;
    // The open conversation's creature lives the same life for its block, seen from the front:
    // its greeting, its turn to listen and its turn to the keeper are toward the front, whatever
    // the town's turn and eye.
    const chosenSlug = mode === 0 && chosen ? order[chosen - 1] : undefined;
    const straight = restCamera(0, 0);
    const greeting =
      greets && resident && standing ? lookUp(standing, resident, straight.angle, steps) : standing;
    const fronted =
      chosenSlug && standing
        ? timeline.life.at(town, greeting ?? standing, at, {
            ...living,
            toward: straight.angle,
            eye: axesOf(straight),
          })
        : undefined;
    const offsets = new Map<string, ArtOffset>();
    let movesDue: number | undefined;
    if (animate) {
      for (const { slug, move, since } of gestures) {
        // The asker breathes once it has rung at the porch, and a delivery nods once its crate is
        // down: the creature's life plays those.
        if (move === "breathe") continue;
        const member = town.cast.find((m) => m.slug === slug);
        if (
          move === "nod" &&
          (town.walkers.some((w) => w.target?.kind === "creature" && w.target.creature === slug) ||
            member?.cue?.putDown !== undefined)
        )
          continue;
        const by = (t: number) => figureMoveAt(move, t - since);
        const shown = by(at);
        if (shown) offsets.set(slug, shown);
        movesDue = earliest(at, movesDue, nextOffsetChange(by, at));
      }
      for (const [slug, by] of lived?.offsets ?? []) offsets.set(slug, by);
    }
    // Over the map it stands as the town has it, at rest.
    const mapped = mode === 1 && chosen ? order[chosen - 1] : undefined;
    const figured = chosenSlug ?? mapped;
    const ownTown =
      mapped === undefined ? (fronted?.world ?? town) : scene(kit, appearance, false, false);
    const shownTown = lived?.world ?? town;
    const shownStanding = lived?.standing ?? glance;
    const view = townView(town, camera, stage);
    const previous = lastScenes.get(owner);
    const honours = details?.honours ?? [];
    const matching =
      animate &&
      previous &&
      previous.kit === kit &&
      previous.appearance === appearance &&
      previous.view.width === view.width &&
      previous.view.height === view.height;
    let arrival = matching ? previous.arrival : undefined;
    if (arrival && ringOver(arrival.ring, at - arrival.started)) arrival = undefined;
    if (matching && previous.model !== model) {
      let change = changesBetween(previous.model, model).find((change) => {
        if (change.kind === "council" || change.kind === "honour") return true;
        const heard =
          change.kind === "creature"
            ? Date.parse(people[Number(change.creature.slice(1))]?.created ?? "")
            : details?.projects[change.creature]?.find((site) => site.id === change.project)
                ?.latest;
        return heard !== undefined && at - heard < freshMs;
      });
      if (!change && !arrival) {
        const earned = honours.find(
          (row) => !previous.honours.has(honourKey(row)) && at - Date.parse(row.earnedAt) < freshMs,
        );
        const point = earned && whereItHappened(model, earned.holder);
        if (earned && point)
          change = { kind: "honour", holder: earned.holder ?? undefined, at: point };
      }
      if (change)
        arrival = {
          id: ++arrivalId,
          change,
          started: at,
          ring: arrivalRing(
            previous.model,
            previous.view,
            model,
            { angle: camera.angle, eye: rest.eye },
            view,
            change,
          ),
        };
    }
    if (mode === 0)
      lastScenes.set(owner, {
        model,
        view,
        kit,
        appearance,
        arrival,
        honours: new Set(honours.map(honourKey)),
      });
    else lastScenes.delete(owner);
    // When the picture next changes: the window sleeps until then.
    const dueAt = animate
      ? earliest(
          at,
          nextDrawnChange(shownTown, shownStanding ?? new Map(), axesOf(camera), at, tick, ambient),
          troupe.nextStepAt(at),
          windows.active() ? (tick + 1) * tickMs : undefined,
          arrival ? at + strideMs : undefined,
          lived?.next,
          movesDue,
          nextTradeStep(shownTown.trade, at),
          nodsUntil,
          Number.isFinite(nextSmoke) ? nextSmoke : undefined,
        )
      : motion && mode === 1 && moves(town, at)
        ? (tick + 1) * tickMs
        : undefined;
    if (animate) scheduleLives(at);
    // Only the town's own clock moves it from here: its walks, work clips, nods and ambient art
    // play from what it already knows, so its next pictures can be drawn ahead of time. A change
    // from outside (a doing, the feed, the view) wakes the window, which drops what was drawn
    // ahead and asks again. An arrival's ring and a greeting the window steps are not drawn ahead.
    const foreseen = animate && !arrival && greeted === 0;
    return {
      foreseen,
      town: shownTown,
      view,
      offsets,
      dueAt,
      clock: at,
      pacing: animate ? timeline.pacing : undefined,
      paceKey: [turn, lift, facing, eye, width, height, room, view.scale, style].join(","),
      chosen: figured,
      reach: figured === undefined ? 0 : reachOf(ownTown, figured),
      figure:
        figured === undefined
          ? undefined
          : {
              town: ownTown,
              standing: fronted?.standing ?? greeting ?? standingFor(ownTown, straight),
              offset: offsets.get(figured),
            },
      arrival: arrival && { ...arrival, elapsed: at - arrival.started },
      at: animate ? at : undefined,
      camera,
      rest,
      kit,
      appearance,
      tick,
      ambient: ambient.tick,
      mode,
      stage,
      standing: shownStanding,
      // The view keeps the open conversation's creature in view; with none open, the one
      // asking. Any creature past the edge keeps its mark there.
      focus:
        mode === 0
          ? (order[chosen - 1] ?? order.find((slug) => readings[slug]?.state === "porch"))
          : undefined,
      marks: mode === 0 ? marks : new Map<string, FeedItem["state"]>(),
    };
  };
  return Object.assign(draw, { street });
}

function rgb(value: number) {
  return `#${value.toString(16).padStart(6, "0")}`;
}

async function townDetails(
  client: Partial<ConsoleClient>,
  people: readonly Contact[],
  now: number,
) {
  const slugs = new Map(people.map((person, i) => [person.slug, `r${i}`]));
  const [sites, honours, handoffs] = await Promise.all([
    client.creatureWorksites?.().catch(() => undefined),
    client.creatureHonours?.().catch(() => undefined),
    client.creatureHandoffs?.().catch(() => undefined),
  ]);
  const knownSites =
    !sites || isServedRefusal(sites)
      ? []
      : sites.flatMap((site) => {
          const creature = slugs.get(site.creature);
          return creature ? [{ ...site, creature }] : [];
        });
  const earned =
    !honours || isServedRefusal(honours)
      ? []
      : honours.flatMap((honour) => {
          if (honour.holder === null) return [honour];
          const holder = slugs.get(honour.holder);
          return holder ? [{ ...honour, holder }] : [];
        });
  const roads =
    !handoffs || isServedRefusal(handoffs)
      ? []
      : handoffs.flatMap((row) => {
          const from = slugs.get(row.from),
            to = slugs.get(row.to);
          return from && to ? [{ ...row, from, to }] : [];
        });
  return {
    honours: earned,
    partnerships: roadsInUse(tallyOf(roads), now),
    projects: projectSitesOf(inOrderOfFounding(knownSites)),
    ...worldStandingOf(earned),
  };
}

function activity(state: FeedItem["state"] | undefined): Semantic {
  switch (state) {
    case "working":
      return "working";
    case "needs-you":
      return "porch";
    case "stopped":
      return "blocked";
    default:
      return "idle";
  }
}

function lookUp(
  standing: ReadonlyMap<string, FacedStand>,
  resident: string,
  angle: number,
  steps: number,
): Standing {
  const spot = standing.get(resident);
  if (!spot || spot.stride !== undefined || spot.heading === undefined) return standing;
  const delta = Math.atan2(Math.sin(angle - spot.heading), Math.cos(angle - spot.heading));
  const heading = spot.heading + Math.sign(delta) * Math.min(Math.abs(delta), steps * eighthTurn);
  return new Map(standing).set(resident, { ...spot, heading });
}

function sampleStaging(town: BlockWorld, opening: boolean): BlockWorld {
  // On the opening diagonal the council eave hides Pip's ear, and the
  // streetlight crosses the porch. Let Pip greet us from the end of the path.
  const cast = town.cast.map((member) => {
    if (member.stands !== member.home) return member;
    const porch = member.stands;
    if (member.slug === "r0") {
      // At street level the well crosses this spot. The troupe walks Pip
      // back to the workshop when the target camera changes.
      if (!opening) return member;
      const ground = { ...porch.ground, z1: porch.ground.z1 + 8 };
      return { ...member, stands: { ...porch, ground, beside: 65 } };
    }
    return member;
  });
  return { ...town, cast };
}

export function sampleLands(): Land[] {
  const peer = (id: string, machine: string, online: boolean) => ({
    stableId: id,
    machine,
    online,
    path: { kind: online ? "direct" : "offline" },
    node: online ? { version: "sample" } : null,
  });
  const lands = landsOf(
    { peers: [peer("a", "Studio", true), peer("b", "Loft", false), peer("c", "Library", true)] },
    { order: ["b", "a", "c"], halls: ["b"] },
  );
  return lands.map((land) => (land.id === "a" ? { ...land, lends: true, loaded: true } : land));
}
