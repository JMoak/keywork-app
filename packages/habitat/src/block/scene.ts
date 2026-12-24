import { day, hour, minute, parseTs } from "../clock/clock.ts";
import { heldAtThePorch } from "../creature/creature.ts";
import {
  type CreatureReading,
  creatureReading,
  threadReading,
  toolClip,
  toolHeldUntil,
} from "../creature/semantic.ts";
import { inOrderOfRaising } from "../render/stead.ts";
import {
  type Creature,
  gateOpen,
  type HabitatState,
  type Landmark,
  type Mill,
  type Slug,
  threadsOf,
} from "../world/types.ts";
import { pathLength } from "./cast.ts";
import { celebrationMs, settingDownMs } from "./delivery.ts";
import { bearingOf, critterParts, type Doing, figureFor } from "./figures.ts";
import {
  easeAfterMs,
  easeOf,
  type Leisure,
  type Shared,
  sharedSpaces,
  type Waiting,
} from "./green.ts";
import { illuminate } from "./illumination.ts";
import {
  type Appearance,
  type BannerTier,
  type BellState,
  type Construction,
  type Glow,
  identityCount,
  type Kit,
  type MonumentTier,
  type RibbonTier,
  type RoadGrade,
  type WallMeaning,
} from "./kit.ts";
import { streetLayout } from "./kits/sketch/street.ts";
import {
  type CellAddress,
  doorSideOf,
  lotOf,
  lotPlace,
  lotSpots,
  marketCell,
  monumentSpot,
  reserved,
  treeSpot,
  wellSpot,
  workshopCell,
} from "./layout.ts";
import { carrierLine, lightLine, townWords } from "./meanings.ts";
import {
  along,
  type BlockWorld,
  type Box,
  type CastMember,
  type Cell,
  cellCenter,
  cellPitch,
  type Footprint,
  halfCell,
  type Item,
  identityRamp,
  movedPart,
  type Part,
  type Plot,
  type Point,
  type RampKey,
  type Side,
  type Spot,
  sideAfter,
  type Tall,
  type Target,
  type Transfer,
  tickMs,
  turnedAbout,
  type Walker,
} from "./model.ts";
import { layRoads, type RoadMap, type RoadRequest } from "./roads.ts";
import { stageFor } from "./sites.ts";
import { mannerOf, type Temperament } from "./temperament.ts";
import { type MarketNow, shelvesAt, type Trade } from "./trade.ts";

export interface ProjectSite {
  readonly id: string;
  readonly floors: number;
  readonly lit: boolean;
  readonly conversations?: number | undefined;
  readonly trackedFiles?: number | undefined;
  readonly since?: number | undefined;
  readonly latest?: number | undefined;
  readonly root?: string | undefined;
  readonly family?: number | undefined;
  readonly heardAt?: number | undefined;
  readonly spot?: number | undefined;
  readonly bound?: BoundProject | undefined;
}

export interface BoundProject {
  readonly project: string;
  readonly root: string;
}

export interface Partnership {
  readonly deliveries?: readonly { readonly from: Slug; readonly sent: number }[];
  readonly between: readonly [Slug, Slug];
  readonly grade: RoadGrade;
}

export interface Decoration {
  readonly garland: boolean;
  readonly ribbon?: RibbonTier | undefined;
  readonly banner: BannerTier;
  readonly star: boolean;
}

export type ToolTier = 0 | 1 | 2 | 3;

export const undecorated: Decoration = { garland: false, banner: 0, star: false };

export type Stance = Extract<Doing, "idle" | "nap" | "sit">;

export interface BlockSceneInput {
  readonly titles?: Readonly<Record<Slug, string>>;
  readonly clockOffsetMinutes?: number;
  readonly kit: Kit;
  readonly appearance: Appearance;
  readonly now: number;
  readonly decorations?: Readonly<Record<Slug, Decoration>> | undefined;
  readonly tools?: Readonly<Record<Slug, ToolTier>> | undefined;
  readonly medals?: Readonly<Record<Slug, boolean>> | undefined;
  readonly temperaments?: Readonly<Record<Slug, Temperament>> | undefined;
  readonly monument?: MonumentTier | undefined;
  readonly lastActivity?: Readonly<Record<Slug, number>> | undefined;
  readonly workingSince?: Readonly<Record<Slug, number>> | undefined;
  readonly readings?: Readonly<Record<Slug, CreatureReading>> | undefined;
  readonly projects?: Readonly<Record<Slug, readonly ProjectSite[]>> | undefined;
  readonly partnerships?: readonly Partnership[] | undefined;
  readonly order?: readonly Slug[] | undefined;
  readonly stances?: Readonly<Record<Slug, Stance>> | undefined;
  readonly waiting?: readonly Waiting[] | undefined;
  readonly leisure?: Leisure | undefined;
  readonly porch?: PorchNow | undefined;
  readonly market?: MarketNow | undefined;
}

export interface PorchNow {
  readonly quiet: boolean;
  readonly note: boolean;
}

export interface Resident {
  readonly slug: Slug;
  readonly order: number;
  readonly identity: number;
  readonly cell: CellAddress;
  readonly door: Side;
}

export interface BlockScene {
  readonly world: BlockWorld;
  readonly residents: readonly Resident[];
  readonly roads: RoadMap;
}

export const smokeAfterMs = 5 * minute;
export const crateLimit = 3;
export const lanternLimit = 3;
export const ivyDays = [7, 30, 90] as const;
export const napAfterMs = 2 * hour;
export const lowestReach = 30;
export const heroSlab = 24;
export const walkerPace = 1.4;
export const storehouseCells = 10;
export const besideTheDoor = 1;
const atTheDoor = 19;
export const besideThePorch = 28;
const windowHeight = 20;

export function blockScene(state: HabitatState, input: BlockSceneInput): BlockScene {
  return new SceneBuilder(state, input).build();
}

export function nextSceneChange(
  state: HabitatState,
  now: number,
  workingSince?: BlockSceneInput["workingSince"],
): number | undefined {
  let next = Infinity;
  const consider = (at: number | undefined) => {
    if (at !== undefined && at > now) next = Math.min(next, at);
  };
  for (const gate of Object.values(state.gates)) {
    if (gate.expiresAt && gateOpen(gate, now)) consider(parseTs(gate.expiresAt));
  }
  for (const { slug, workshop } of Object.values(state.creatures)) {
    if (workshop.boardedAt !== undefined) continue;
    const start = workingSince?.[slug];
    if (start !== undefined) consider(start + smokeAfterMs);
    const raised = parseTs(workshop.raisedAt);
    for (const days of ivyDays) consider(raised + days * day);
    let last = raised;
    for (const thread of threadsOf(state, slug)) {
      const reading = threadReading(thread, state, now);
      consider(reading.staleAt);
      consider(toolHeldUntil(reading.tool));
      if (reading.state === "working") consider(reading.since + smokeAfterMs);
      last = Math.max(last, parseTs(thread.lastActivityAt));
    }
    if (creatureReading(state, slug, now).state === "idle") {
      consider(last + easeAfterMs);
      consider(last + napAfterMs);
    }
  }
  return Number.isFinite(next) ? next : undefined;
}

export function sceneActivity(
  state: HabitatState,
  now: number,
  workingSince?: BlockSceneInput["workingSince"],
): string {
  const creatures = Object.values(state.creatures);
  const readings = readingsOf(state, creatures, now);
  const ease = easeOf(state, readings, now);
  return JSON.stringify(
    creatures.map((creature) => {
      const slug = creature.slug;
      const reading = readings[slug];
      return [
        doingOf(state, slug, reading, now),
        reading?.carrier?.tool?.name,
        reading?.carrier?.tool?.until,
        reading?.carrier?.stumbledAt,
        reading?.carrier?.back?.at,
        reading?.carrier?.since,
        reading?.carrier && state.threads[reading.carrier.thread]?.title,
        (ease.idleFor(slug) ?? 0) >= easeAfterMs,
        workingSince?.[slug],
        workshopLights(state, slug, { now, readings, workingSince }),
        reading?.notes,
        cratesAtTheDoor(state, slug, reading),
        openGates(state, slug, now),
        ivyOf(creature, now),
      ];
    }),
  );
}

function readingsOf(state: HabitatState, residents: readonly { slug: Slug }[], now: number) {
  return Object.fromEntries(
    residents.map(({ slug }) => [
      slug,
      heldAtThePorch(creatureReading(state, slug, now), state, slug),
    ]),
  );
}

function openGates(state: HabitatState, slug: Slug, now: number): number {
  return Math.min(
    lanternLimit,
    Object.values(state.gates).filter((gate) => gate.creature === slug && gateOpen(gate, now))
      .length,
  );
}

export function identityIndex(seed: number, identities: number): number {
  return Math.max(0, Math.floor(seed)) % Math.max(1, identities);
}

export function residentsOf(
  state: HabitatState,
  kit: Kit,
  stored: readonly Slug[] = [],
): Resident[] {
  const alphabetical = Object.keys(state.creatures).sort();
  return addressesOf(state, stored).flatMap(({ slug, order }) => {
    const creature = state.creatures[slug];
    if (creature === undefined) return [];
    const cell = workshopCell(order);
    return [
      {
        slug,
        order,
        identity: identityIndex(seedOf(creature, alphabetical), identityCount(kit)),
        cell,
        door: doorSideOf(cell),
      },
    ];
  });
}

export function workshopLights(
  state: HabitatState,
  slug: Slug,
  input: Pick<BlockSceneInput, "now" | "readings" | "workingSince" | "projects">,
) {
  const dark = { lit: false, loft: false, smoke: false, pending: false };
  const resident = state.creatures[slug];
  if (!resident || resident.workshop.boardedAt !== undefined) return dark;
  const reading = input.readings?.[slug] ?? creatureReading(state, slug, input.now);
  const running = threadsOf(state, slug).flatMap((thread) => {
    const own = threadReading(thread, state, input.now);
    return own.state === "working" ? [own.since] : [];
  });
  const since =
    input.workingSince?.[slug] ??
    (reading.carrier?.state === "working" ? reading.carrier.since : Infinity);
  const lit =
    input.projects?.[slug]?.some((site) => site.lit) === true ||
    reading.state === "working" ||
    running.length > 0 ||
    Number.isFinite(input.workingSince?.[slug]);
  return {
    lit,
    loft: lit && reading.lanterns > 0,
    smoke: lit && input.now - Math.min(since, ...running) >= smokeAfterMs,
    pending: (state.storehouse.kept?.unopened[slug] ?? reading.crates) > 0,
  };
}

function addressesOf(
  state: HabitatState,
  stored: readonly Slug[],
): { readonly slug: Slug; readonly order: number }[] {
  const kept = new Set(stored);
  const arriving = inOrderOfRaising(Object.values(state.creatures))
    .map((creature) => creature.slug)
    .filter((slug) => !kept.has(slug));
  return [...kept, ...arriving].map((slug, order) => ({ slug, order }));
}

export function wallsAround(door: Side): Readonly<Record<Side, WallMeaning>> {
  const meanings: readonly WallMeaning[] = ["door", "bench", "shelf", "board"];
  return Object.fromEntries(
    meanings.map((meaning, turn) => [sideAfter(door, turn), meaning]),
  ) as Record<Side, WallMeaning>;
}

export function doingOf(
  state: HabitatState,
  slug: Slug,
  reading: CreatureReading | undefined,
  now: number,
  lastActivity?: number,
): Doing {
  switch (reading?.state ?? "idle") {
    case "porch":
      return "porch";
    case "blocked":
      return "blocked";
    case "back":
      return reading?.carrier?.back?.crate === true ? "walk" : "wait";
    case "working":
      return "work";
    case "paused":
      return "sit";
    case "idle":
      return napping(state, slug, now, lastActivity) ? "nap" : "idle";
  }
}

function poseCue(doing: Doing, carrier: CreatureReading["carrier"]): CastMember["cue"] {
  if (!carrier) return undefined;
  if (doing === "porch") return { pose: "ring", from: carrier.since, until: carrier.since + 1500 };
  if (doing === "work" && carrier.stumbledAt) {
    const from = parseTs(carrier.stumbledAt);
    return { pose: "stumble", from, until: from + 500 };
  }
  if (doing === "wait" && carrier.back) {
    const from = parseTs(carrier.back.at);
    return { pose: "celebrate", from, until: from + celebrationMs };
  }
  return undefined;
}

export function standsAtThePorch(doing: Doing): boolean {
  return doing === "porch" || doing === "wait";
}

export function deliveredBy(state: HabitatState, slug: Slug): number {
  return state.storehouse.delivered[slug] ?? 0;
}

export function shelvesFilled(state: HabitatState): number {
  return state.storehouse.kept?.shelved ?? state.storehouse.shelves.length;
}

export function cratesAtTheDoor(
  state: HabitatState,
  slug: Slug,
  reading: CreatureReading | undefined,
): number {
  const kept = state.storehouse.kept;
  return kept === undefined ? doorCrates(reading) : (kept.unopened[slug] ?? 0);
}

export function doorCrates(reading: CreatureReading | undefined): number {
  if (reading === undefined) return 0;
  const inHand = reading.state === "back" && reading.carrier?.back?.crate === true;
  return Math.max(0, reading.crates - (inHand ? 1 : 0));
}

export function storeysFor(delivered: number): number {
  return 1 + (delivered >= 3 ? 1 : 0) + (delivered >= 6 ? 1 : 0);
}

interface CellDraft {
  readonly cx: number;
  readonly cz: number;
  readonly items: Item[];
  foot: Footprint | undefined;
  glow: readonly Glow[];
}

interface Raised {
  readonly reach: number;
  readonly ground: Footprint;
}

interface Placing {
  readonly at?: Point;
  readonly anchor?: Point;
  readonly target?: Target;
  readonly ramp?: RampKey;
}

class SceneBuilder {
  private readonly state: HabitatState;
  private readonly input: BlockSceneInput;
  private readonly kit: Kit;
  private readonly night: boolean;
  private readonly pooled: boolean;
  private readonly alphabetical: readonly string[];
  private readonly residents: readonly Resident[];
  private readonly readings: Readonly<Record<Slug, CreatureReading>>;
  private readonly lights: Map<Slug, ReturnType<typeof workshopLights>>;
  private readonly cells = new Map<string, CellDraft>();
  private readonly footprints = new Map<Slug, Footprint>();
  private readonly walkers: Walker[] = [];
  private readonly transfers: Transfer[] = [];
  private readonly cast: CastMember[] = [];
  private readonly raised: Raised[] = [];
  private readonly marketLand: CellAddress | undefined;
  private marketStands: { readonly draft: CellDraft; readonly reach: number } | undefined;
  private trade: Trade | undefined;
  private porch: Plot | undefined;
  private shared: Shared | undefined;
  private reach = lowestReach;

  constructor(state: HabitatState, input: BlockSceneInput) {
    this.state = state;
    this.input = input;
    this.kit = input.kit;
    const colours = input.kit.colours[input.appearance];
    this.night = colours.night;
    this.pooled = colours.pool !== undefined;
    this.alphabetical = Object.keys(state.creatures).sort();
    this.residents = residentsOf(state, input.kit, input.order);
    this.marketLand = input.market?.stalls.length
      ? marketCell(this.residents.map(({ cell }) => cell))
      : undefined;
    this.readings = input.readings ?? readingsOf(state, this.residents, input.now);
    this.lights = new Map(
      this.residents.map(({ slug }) => [
        slug,
        workshopLights(state, slug, { ...input, readings: this.readings }),
      ]),
    );
  }

  build(): BlockScene {
    this.house();
    this.storehouse();
    this.cell(reserved.green);
    if (this.landmark("well") !== undefined) {
      this.place(reserved.green, "well", this.kit.prop({ kind: "well" }), { at: wellSpot });
    }
    const monument = this.input.monument ?? 0;
    if (monument > 0) {
      this.place(reserved.green, "monument", this.kit.prop({ kind: "monument", tier: monument }), {
        at: monumentSpot,
        target: { kind: "monument" },
      });
    }
    this.millBuilding();
    this.market();
    for (const resident of this.residents) this.workshop(resident);
    this.gather();
    const roads = layRoads(this.roadRequests());
    this.figures(roads);
    return { world: this.finish(roads), residents: this.residents, roads };
  }

  private gather(): void {
    this.shared = sharedSpaces({
      kit: this.kit,
      residents: this.residents,
      projects: this.input.projects,
      waiting: this.input.waiting,
      kept: (slug) => this.keptFromGathering(this.state.creatures[slug]),
      land: (cell) => this.cells.has(addressKey(cell)),
      mill: houseMill(this.state) !== undefined,
      market: this.marketLand,
      ease: easeOf(
        this.state,
        this.readings,
        this.input.now,
        this.input.leisure,
        this.input.lastActivity,
      ),
    });
    const council = this.shared.council;
    if (council !== undefined) {
      this.place(reserved.green, "council", council.built, council.placing);
    }
  }

  private keptFromGathering(creature: Creature | undefined): boolean {
    if (creature === undefined || creature.workshop.boardedAt !== undefined) return true;
    const doing = this.doingOf(creature);
    return standsAtThePorch(doing) || doing === "blocked";
  }

  private house(): void {
    const built = this.kit.house({
      lit: [...this.lights.values()].some((light) => light.lit),
      bell: this.bell(),
      note: this.input.porch?.note === true,
      vane: this.landmark("weathervane") !== undefined,
      tree: this.landmark("tree") !== undefined,
      smoke: false,
      night: this.night,
    });
    this.place(reserved.house, "house", built, { target: { kind: "house" } });
    if (built.foot !== undefined) {
      this.porch = {
        cell: reserved.house,
        ground: built.foot,
        door: "pz",
        beside: besideThePorch,
      };
    }
    if (this.landmark("tree") !== undefined) {
      this.place(reserved.house, "tree", this.kit.prop({ kind: "tree" }), { at: treeSpot });
    }
  }

  private bell(): BellState {
    if (this.input.porch?.quiet === true) return "wrapped";
    const asked = Object.values(this.readings).some((reading) => reading.state === "porch");
    return asked ? "ringing" : "still";
  }

  private storehouse(): void {
    const built = this.kit.storehouse({
      shelves: Math.min(storehouseCells, shelvesFilled(this.state)),
    });
    this.place(reserved.storehouse, "storehouse", built, { target: { kind: "storehouse" } });
  }

  private millBuilding(): void {
    const mill = houseMill(this.state);
    if (mill === undefined) return;
    const built = this.kit.mill({
      turning: mill.loaded.length === 0 ? "still" : mill.busy ? "quick" : "drift",
      busy: mill.busy,
    });
    this.place(reserved.mill, "mill", built, { target: { kind: "mill", mill: mill.id } });
  }

  private market(): void {
    const cell = this.marketLand;
    const market = this.input.market;
    if (cell === undefined || market === undefined) return;
    const built = this.kit.market({ stalls: shelvesAt(market, this.input.now) });
    this.place(cell, "market", built, { target: { kind: "market" } });
    const land = cellCenter(cell.cx, cell.cz);
    const standing = ({ x, y, z }: Spot): Spot => ({ x: x + land.x, y, z: z + land.z });
    const { supply } = market;
    const filled = supply && market.stalls[supply.stall];
    const jars = supply && built.shelves[supply.stall]?.slice(supply.from, filled?.jars);
    this.trade = {
      sales: (market.sales ?? []).flatMap(({ stall, to, sent }) => {
        const buyer = this.residents.find(({ slug }) => slug === to);
        const shelf = built.shelves[stall];
        const from = shelf?.[Math.min(shelf.length - 1, market.stalls[stall]?.jars ?? 0)];
        if (buyer === undefined || from === undefined) return [];
        const home = cellCenter(buyer.cell.cx, buyer.cell.cz);
        const line = lightLine(
          market.stalls[stall]?.name ?? "",
          this.state.creatures[to]?.name ?? to,
        );
        return [{ from: standing(from), to: { ...home, y: windowHeight }, sent, line }];
      }),
      ...(supply && filled?.standing === "open" && jars?.length
        ? {
            supply: { sent: supply.sent, over: standing(built.roof), shelves: jars.map(standing) },
          }
        : {}),
    };
  }

  private workshop(resident: Resident): void {
    const creature = this.state.creatures[resident.slug];
    const light = this.lights.get(resident.slug);
    if (creature === undefined || !light) return;
    const reading = this.readings[resident.slug];
    const delivered = deliveredBy(this.state, creature.slug);
    const built = this.kit.workshop({
      seed: seedOf(creature, this.alphabetical),
      order: resident.order,
      walls: wallsAround(resident.door),
      door: resident.door,
      storeys: storeysFor(delivered),
      ...light,
      delivered,
      chores: creature.chores.length,
      notes: reading?.notes ?? 0,
      gates: openGates(this.state, creature.slug, this.input.now),
      ivy: ivyOf(creature, this.input.now),
      boarded: creature.workshop.boardedAt !== undefined,
      night: this.night,
      ...(this.input.decorations?.[creature.slug] ?? undecorated),
    });
    const center = cellCenter(resident.cell.cx, resident.cell.cz);
    const footprint = {
      x0: built.footprint.x0 + center.x,
      x1: built.footprint.x1 + center.x,
      z0: built.footprint.z0 + center.z,
      z1: built.footprint.z1 + center.z,
    };
    this.footprints.set(creature.slug, footprint);
    const ramp = identityRamp(resident.identity);
    const target: Target = { kind: "workshop", creature: creature.slug };
    this.place(resident.cell, "workshop", { ...built, annexes: [] }, { target, ramp });
    const crates = Math.min(crateLimit, cratesAtTheDoor(this.state, creature.slug, reading));
    const wall =
      resident.door === "pz" || resident.door === "nz"
        ? footprint.x1 - footprint.x0
        : footprint.z1 - footprint.z0;
    for (let index = 0; index < crates; index += 1) {
      const spot = along(footprint, resident.door, wall - 4 - index * 7, 4);
      this.place(resident.cell, "crate", this.kit.prop({ kind: "crate" }), {
        at: { x: spot.x - center.x, z: spot.z - center.z },
      });
    }
    for (const annex of built.annexes ?? []) {
      this.place(
        resident.cell,
        annex.what,
        { parts: annex.parts, reach: 0 },
        { ramp, anchor: { x: annex.x, z: annex.z } },
      );
    }
    this.projects(resident, creature);
  }

  private projects(resident: Resident, creature: Creature): void {
    this.cell(lotOf(resident.cell));
    (this.input.projects?.[creature.slug] ?? []).forEach((site, index) => {
      const spot = site.spot ?? index;
      const { cell, at } = lotPlace(resident.cell, spot);
      for (let nearer = 0; nearer < spot; nearer += lotSpots.length) {
        this.cell(lotPlace(resident.cell, nearer).cell);
      }
      const built = this.kit.project({
        stage: stageFor(site.conversations ?? 1, site.trackedFiles),
        daylight: !this.night,
        seed: seedOf(creature, this.alphabetical),
        order: resident.order,
        lit: site.lit && creature.workshop.boardedAt === undefined,
        name: lastPartOf(site.id),
        family: site.family,
      });
      this.place(cell, "project", resident.door === "pz" ? built : facingAway(built), {
        at,
        target: { kind: "shed", creature: creature.slug, project: site.id },
        ramp: identityRamp(resident.identity),
      });
    });
  }

  private roadRequests(): RoadRequest[] {
    const land = (cell: CellAddress): boolean => this.cells.has(addressKey(cell));
    const porch = { cell: reserved.house, door: "pz" as const };
    const requests: RoadRequest[] = [
      { from: { cell: reserved.storehouse, door: "pz" }, to: porch, grade: 1, land },
      ...this.residents.map((resident) => ({
        from: { cell: resident.cell, door: resident.door },
        to: porch,
        grade: 1 as RoadGrade,
        land,
      })),
    ];
    for (const pair of this.partnerships()) {
      requests.push({
        from: { cell: pair.a.cell, door: pair.a.door },
        to: { cell: pair.b.cell, door: pair.b.door },
        grade: pair.grade,
        land,
      });
    }
    if (this.marketLand !== undefined) {
      requests.push({ from: { cell: this.marketLand, door: "pz" }, to: porch, grade: 1, land });
    }
    return requests;
  }

  private partnerships() {
    return (this.input.partnerships ?? []).flatMap((partnership) => {
      const [a, b] = partnership.between.map((slug) =>
        this.residents.find((resident) => resident.slug === slug),
      );
      if (a === undefined || b === undefined || a === b || partnership.grade === 0) return [];
      return [{ a, b, grade: partnership.grade, deliveries: partnership.deliveries }];
    });
  }

  private figures(roads: RoadMap): void {
    const routes = roads.routes();
    this.partnerships().forEach((pair, index) => {
      const route = routes[this.residents.length + 1 + index];
      if (route === undefined) return;
      for (const delivery of pair.deliveries ?? []) {
        const [from, to] =
          delivery.from === pair.a.slug ? ([pair.a, pair.b] as const) : ([pair.b, pair.a] as const);
        this.transfers.push({
          line: carrierLine(
            this.state.creatures[from.slug]?.name ?? from.slug,
            this.state.creatures[to.slug]?.name ?? to.slug,
          ),
          sent: delivery.sent,
          ramp: identityRamp(from.identity),
          from: cellCenter(from.cell.cx, from.cell.cz),
          to: cellCenter(to.cell.cx, to.cell.cz),
          path: from === pair.a ? route.points : [...route.points].reverse(),
        });
      }
    });
    this.residents.forEach((resident, index) => {
      const creature = this.state.creatures[resident.slug];
      const ground = this.footprints.get(resident.slug);
      if (creature === undefined || ground === undefined) return;
      if (creature.workshop.boardedAt !== undefined) return;
      const doing = this.doingOf(creature);
      const call = this.shared?.call(resident.slug);
      const figure = figureFor(creature.skin, creature.seed);
      const carrier = this.readings[resident.slug]?.carrier;
      const parts = critterParts(figure, doing, resident.order, {
        ...bearingOf(this.input, resident.slug),
        pose: doing === "work" ? toolClip(carrier?.tool?.name) : undefined,
      });
      const ramp = identityRamp(resident.identity);
      const toThePorch = routes[1 + index];
      const pending = this.lights.get(resident.slug)?.pending;
      const home: Plot = {
        cell: resident.cell,
        ground,
        door: resident.door,
        beside: doing === "idle" || pending ? besideTheDoor : atTheDoor,
        ...(pending && { lamp: true }),
      };
      if (call === undefined && doing === "walk" && toThePorch && carrier?.back) {
        const sent = parseTs(carrier.back.at);
        const pace = walkerPace * mannerOf(this.input.temperaments?.[resident.slug]).road;
        const arrives = sent + Math.ceil(pathLength(toThePorch.points) / pace) * tickMs;
        const from = arrives + settingDownMs;
        this.walkers.push({
          what: "creature",
          sent,
          arrives,
          pace,
          parts,
          ramp,
          path: toThePorch.points,
          target: { kind: "creature", creature: resident.slug },
          atDoor: {
            slug: resident.slug,
            order: resident.order,
            home,
            stands: this.porch ?? home,
            road: toThePorch.points,
            still: false,
            ramp,
            parts: critterParts(
              figure,
              "wait",
              resident.order,
              bearingOf(this.input, resident.slug),
            ),
            cue: { pose: "celebrate", from, until: from + celebrationMs, putDown: arrives },
          },
        });
        return;
      }
      this.cast.push({
        cue: poseCue(doing, carrier),
        slug: resident.slug,
        order: resident.order,
        home,
        stands:
          call?.stands ??
          (standsAtThePorch(doing) && toThePorch !== undefined ? (this.porch ?? home) : home),
        road: toThePorch?.points ?? [],
        still: doing === "nap" || doing === "sit",
        parts,
        ramp,
        ...(call === undefined ? {} : { seat: call.seat }),
      });
    });
  }

  private doingOf(creature: Creature): Doing {
    const read = doingOf(
      this.state,
      creature.slug,
      this.readings[creature.slug],
      this.input.now,
      this.input.lastActivity?.[creature.slug],
    );
    if (read !== "idle" && read !== "nap") return read;
    if (this.lights.get(creature.slug)?.lit) return "work";
    if (this.input.porch?.quiet && read === "idle") return "nap";
    const chosen = this.input.stances?.[creature.slug];
    return chosen === undefined || chosen === "idle" ? read : chosen;
  }

  private finish(roads: RoadMap): BlockWorld {
    const first = Math.min(
      ...Object.values(this.state.creatures)
        .map((c) => Date.parse(c.workshop.raisedAt))
        .filter(Number.isFinite),
    );
    const roots = ivyDays.filter((days) => this.input.now - first >= days * day).length;
    const drafts = [...this.cells.values()];
    const seen = new Set<string>();
    for (const draft of drafts) {
      for (const [i, j] of [
        [draft.cx, draft.cz],
        [draft.cx + 1, draft.cz],
        [draft.cx, draft.cz + 1],
        [draft.cx + 1, draft.cz + 1],
      ] as const) {
        if (seen.has(`${i},${j}`)) continue;
        seen.add(`${i},${j}`);
        if (!roads.cornerGrade({ i, j })) continue;
        const center = cellCenter(draft.cx, draft.cz);
        this.place(draft, "road-lamp", this.kit.prop({ kind: "road-lamp", lit: this.night }), {
          at: { x: i * cellPitch - halfCell - center.x, z: j * cellPitch - halfCell - center.z },
        });
      }
    }
    for (const draft of drafts) {
      const edges = roads.edgesOf(draft);
      const selling =
        this.marketLand !== undefined && addressKey(draft) === addressKey(this.marketLand);
      if (selling || !draft.foot || (!edges.south && !edges.north)) continue;
      const front = edges.south ? 1 : -1;
      this.place(draft, "flowers", this.kit.prop({ kind: "flowers" }), {
        at: { x: front * 19, z: front * 17 },
      });
    }
    const cells: Cell[] = drafts.map((draft) => {
      const center = cellCenter(draft.cx, draft.cz);
      const ground = this.kit
        .ground({
          cx: draft.cx,
          cz: draft.cz,
          worn: draft.foot,
          roots,
          roads: roads.edgesOf(draft),
          glow: this.pooled ? draft.glow : [],
          night: this.night,
          pooled: this.pooled,
          shadow: this.kit.colours[this.input.appearance].shadow,
        })
        .parts.flatMap((part): Box[] => {
          const moved = movedPart(part, center.x, center.z);
          return "box" in moved ? [moved.box] : [];
        });
      return { cx: draft.cx, cz: draft.cz, land: true, fog: 0, ground, items: draft.items };
    });
    const home = drafts.filter((draft) => draft !== this.marketStands?.draft);
    const xs = home.map((cell) => cell.cx * cellPitch);
    const zs = home.map((cell) => cell.cz * cellPitch);
    const land: Footprint = {
      x0: Math.min(...xs) - halfCell,
      x1: Math.max(...xs) + halfCell,
      z0: Math.min(...zs) - halfCell,
      z1: Math.max(...zs) + halfCell,
    };
    const skyline = skylineOf(land, this.raised);
    const street = streetLayout(cells, land, skyline, this.kit.id);
    return {
      cells,
      words: townWords(
        this.state,
        this.input,
        this.residents,
        this.readings,
        (creature) => this.doingOf(creature),
        this.bell(),
        shelvesFilled(this.state),
        houseMill(this.state),
        this.night,
      ),
      street,
      illumination: illuminate(cells, this.night),
      roots,
      walkers: this.walkers,
      transfers: this.transfers,
      trade: this.trade,
      cast: this.cast,
      bounds: {
        minX: land.x0,
        maxX: land.x1,
        minZ: land.z0,
        maxZ: land.z1,
        height: this.reach,
        slab: heroSlab,
        skyline: skylineOf(land, [
          { reach: lowestReach, ground: land },
          ...this.raised,
          // The market stands outside the framed town, and still has to fit under its sky.
          ...(this.marketStands
            ? [{ reach: this.marketStands.reach, ground: middleOf(land) }]
            : []),
        ]),
      },
    };
  }

  private cell(address: CellAddress): CellDraft {
    const key = addressKey(address);
    const known = this.cells.get(key);
    if (known !== undefined) return known;
    const draft: CellDraft = {
      cx: address.cx,
      cz: address.cz,
      items: [],
      foot: undefined,
      glow: [],
    };
    this.cells.set(key, draft);
    return draft;
  }

  private place(
    address: CellAddress,
    what: string,
    built: Construction,
    options: Placing = {},
  ): void {
    const draft = this.cell(address);
    const center = cellCenter(address.cx, address.cz);
    const at = options.at ?? { x: 0, z: 0 };
    const dx = center.x + at.x;
    const dz = center.z + at.z;
    const moved = (parts: readonly Part[]): Part[] => parts.map((part) => movedPart(part, dx, dz));
    const decorate = {
      ...(options.target === undefined ? {} : { target: options.target }),
      ...(options.ramp === undefined ? {} : { ramp: options.ramp }),
    };
    const anchor = options.anchor ?? anchorOf(built, at);
    draft.items.push({
      what,
      x: center.x + anchor.x,
      z: center.z + anchor.z,
      parts: moved(built.parts),
      ...(built.lights === undefined
        ? {}
        : { lights: built.lights.map((lit) => ({ ...lit, x: lit.x + dx, z: lit.z + dz })) }),
      ...(built.crown === undefined
        ? {}
        : {
            crown: built.crown.map((crowning) => ({
              x: crowning.x + dx,
              z: crowning.z + dz,
              part: movedPart(crowning.part, dx, dz),
            })),
          }),
      ...decorate,
    });
    for (const annex of built.annexes ?? []) {
      draft.items.push({
        what: `${what} ${annex.what}`,
        x: dx + annex.x,
        z: dz + annex.z,
        parts: moved(annex.parts),
        ...decorate,
      });
    }
    if (built.foot !== undefined) draft.foot = built.foot;
    if (built.glow !== undefined && built.glow.length > 0) {
      draft.glow = built.glow.map((glow) => ({
        ...glow,
        colour: options.ramp === undefined ? glow.colour : rampedRole(glow.colour, options.ramp),
        x0: glow.x0 + dx,
        x1: glow.x1 + dx,
        z0: glow.z0 + dz,
        z1: glow.z1 + dz,
      }));
    }
    this.reach = Math.max(this.reach, built.reach);
    if (what === "market") this.marketStands = { draft, reach: built.reach };
    else this.raised.push({ reach: built.reach, ground: groundUnder(built, dx, dz) });
  }

  private landmark(kind: Landmark["kind"]): Landmark | undefined {
    return this.state.landmarks.find((landmark) => landmark.kind === kind);
  }
}

function facingAway(built: Construction): Construction {
  return {
    ...built,
    parts: built.parts.map(turnedAbout),
    ...(built.crown === undefined
      ? {}
      : {
          crown: built.crown.map((crowning) => ({
            x: -crowning.x,
            z: -crowning.z,
            part: turnedAbout(crowning.part),
          })),
        }),
    ...(built.annexes === undefined
      ? {}
      : {
          annexes: built.annexes.map((annex) => ({
            ...annex,
            x: -annex.x,
            z: -annex.z,
            parts: annex.parts.map(turnedAbout),
          })),
        }),
  };
}

function groundUnder(built: Construction, dx: number, dz: number): Footprint {
  const stood = [...built.parts, ...(built.crown ?? []).map((crowning) => crowning.part)].map(
    (part): Footprint =>
      "box" in part
        ? part.box
        : { x0: part.sprite.x, x1: part.sprite.x, z0: part.sprite.z, z1: part.sprite.z },
  );
  const held = stood.length === 0 ? [{ x0: 0, x1: 0, z0: 0, z1: 0 }] : stood;
  return {
    x0: Math.min(...held.map((each) => each.x0)) + dx,
    x1: Math.max(...held.map((each) => each.x1)) + dx,
    z0: Math.min(...held.map((each) => each.z0)) + dz,
    z1: Math.max(...held.map((each) => each.z1)) + dz,
  };
}

function middleOf({ x0, x1, z0, z1 }: Footprint): Footprint {
  const x = (x0 + x1) / 2;
  const z = (z0 + z1) / 2;
  return { x0: x, x1: x, z0: z, z1: z };
}

function skylineOf(land: Footprint, raised: readonly Raised[]): Tall[] {
  const middle = { x: (land.x0 + land.x1) / 2, z: (land.z0 + land.z1) / 2 };
  const talls = raised.map(({ reach, ground }): Tall => {
    const across = Math.max(Math.abs(ground.x0 - middle.x), Math.abs(ground.x1 - middle.x));
    const deep = Math.max(Math.abs(ground.z0 - middle.z), Math.abs(ground.z1 - middle.z));
    return { reach, fromASide: Math.max(across, deep), fromACorner: Math.hypot(across, deep) };
  });
  return talls.filter(
    (tall, index) => !talls.some((other, at) => at !== index && overtops(other, tall, at < index)),
  );
}

function overtops(other: Tall, tall: Tall, first: boolean): boolean {
  const atLeast =
    other.reach >= tall.reach &&
    other.fromASide >= tall.fromASide &&
    other.fromACorner >= tall.fromACorner;
  const more =
    other.reach > tall.reach ||
    other.fromASide > tall.fromASide ||
    other.fromACorner > tall.fromACorner;
  return atLeast && (more || first);
}

function lastPartOf(directory: string): string {
  return (
    directory
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1) ?? directory
  );
}

function anchorOf(built: Construction, at: Point): Point {
  const first = built.parts.find((part) => "box" in part);
  if (first === undefined || !("box" in first)) {
    const sprite = built.parts.find((part) => "sprite" in part);
    return sprite !== undefined && "sprite" in sprite
      ? { x: at.x + sprite.sprite.x, z: at.z + sprite.sprite.z }
      : at;
  }
  return {
    x: at.x + (first.box.x0 + first.box.x1) / 2,
    z: at.z + (first.box.z0 + first.box.z1) / 2,
  };
}

function houseMill(state: HabitatState): Mill | undefined {
  const house = Object.values(state.parcels).find((parcel) => parcel.roles.includes("house"))?.id;
  return Object.values(state.mills)
    .filter(
      (mill) =>
        mill.parcel === house || (house === undefined && state.parcels[mill.parcel] === undefined),
    )
    .sort((a, b) => a.builtAt.localeCompare(b.builtAt) || a.id.localeCompare(b.id))[0];
}

function ivyOf(creature: Creature, now: number): number {
  const age = (now - parseTs(creature.workshop.raisedAt)) / day;
  return ivyDays.filter((days) => age >= days).length;
}

function napping(state: HabitatState, slug: Slug, now: number, lastActivity = -Infinity): boolean {
  const raised = state.creatures[slug]?.workshop.raisedAt;
  const latest = Math.max(
    lastActivity,
    raised === undefined ? Number.NEGATIVE_INFINITY : parseTs(raised),
    ...threadsOf(state, slug).map((thread) => parseTs(thread.lastActivityAt)),
  );
  return now - latest >= napAfterMs;
}

function seedOf(creature: Creature, alphabetical: readonly string[]): number {
  return creature.seed ?? alphabetical.indexOf(creature.slug);
}

function rampedRole(role: string, ramp: RampKey): string {
  return /^(?:hue|glow)\./.test(role) ? `${role}#${ramp}` : role;
}

function addressKey(address: CellAddress): string {
  return `${address.cx},${address.cz}`;
}
