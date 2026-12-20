import type { HabitatState, PowerTier, StepContext } from "@keywork-app/habitat";
import {
  type Appearance,
  type ArtOffset,
  type ArtRect,
  aspectShown,
  axesOf,
  type BlockPalette,
  type BlockScene,
  backdropOf,
  blockScene,
  type Camera,
  changesBetween,
  type DrawList,
  drawList,
  figureRectsOf,
  firefliesOf,
  forcedBlockPalette,
  type Hit,
  hitAt,
  type Kit,
  leisureMemory,
  levelEye,
  markRectsOf,
  moves,
  nextSceneChange,
  type Partnership,
  type Picture,
  type PlaceRects,
  type PorchMark,
  type ProjectSite,
  pathKey,
  placeOfTarget,
  placeRectsOf,
  pointAt,
  type Quad,
  rectOfPlace,
  resolveBlockPalette,
  restCamera,
  risingCells,
  samePlace,
  sceneActivity,
  shownShare,
  sideNameOf,
  type Temperament,
  type BlockWorld as Town,
  type TownChange,
  type TownExtent,
  tickMs,
  townExtent,
  townLines,
  townMargin,
  type View,
  viewOf,
  type Waiting,
  windowFades,
  withLineRects,
  workMarkLine,
} from "@keywork-app/habitat/block";
import type { QuietReason, SteadPlace } from "@keywork-app/protocol";
import { arrivalRing, withFiguresMoved } from "./scene-motion.ts";
import "./block.css";
import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { onConsoleShownChange, pageUnseen } from "../../../host/page-shown.ts";
import type { Rect } from "../../../layout/index.ts";
import { inWindowOf, nothing } from "../../../surfaces/runtime/realm.ts";
import { activeFrameMs, browserFieldHost, type FieldPicture, steadField } from "../field.ts";
import {
  devicePixelRatioOf,
  forcedColorsActive,
  forcedColorsQuery,
  paletteSourceOf,
  reducedMotionActive,
  reducedMotionQuery,
  watchMedia,
  watchSize,
  watchTheme,
} from "../painter.ts";
import type { SteadPlaceBoard } from "./board.ts";
import { GatheringCards } from "./gathering-cards.tsx";
import { GreenCard } from "./green-card.tsx";
import type { SteadStanding } from "./honours.ts";
import {
  type CameraMotion,
  cameraAt,
  cornered,
  lifted,
  moving,
  restAngle,
  settled,
  stillMotion,
  turned,
} from "./motion.ts";
import { paintPicture, presentFrame, textureCache } from "./paint.ts";
import { SiteCard } from "./site-card.tsx";
import { herdOnTheStead, type Stances } from "./stances.ts";
import {
  type Arrival,
  arrivalOf,
  arrived,
  freshMs,
  paintArrival,
  releaseArrival,
  snapshotOf,
} from "./transition.ts";
import { createTroupe } from "./troupe.ts";

export interface BlockWorldProps {
  readonly world: HabitatState;
  readonly focused: boolean;
  readonly hidden: boolean;
  readonly kit: Kit;
  readonly light?: Appearance | undefined;
  readonly holding?: boolean | undefined;
  readonly eye?: number | undefined;
  readonly corners?: boolean | undefined;
  readonly order?: readonly string[] | undefined;
  readonly workingSince?: Readonly<Record<string, number>> | undefined;
  readonly projects?: Readonly<Record<string, readonly ProjectSite[]>> | undefined;
  readonly partnerships?: readonly Partnership[] | undefined;
  readonly standing?: SteadStanding | undefined;
  readonly temperaments?: Readonly<Record<string, Temperament>> | undefined;
  readonly waiting?: readonly Waiting[] | undefined;
  readonly quiet?: QuietReason | undefined;
  readonly note?: boolean | undefined;
  readonly board?: SteadPlaceBoard | undefined;
  readonly held?: SteadPlace | undefined;
  readonly panTo?: string | SteadPlace | undefined;
  readonly keepClear?: readonly Rect[] | undefined;
  readonly label?: string | undefined;
  readonly needing?: readonly string[] | undefined;
  readonly markLines?: readonly string[] | undefined;
  readonly framing?: ((fit: StageFit) => StageFraming) | undefined;
  readonly cardsWithin?: Rect | undefined;
  readonly figureMoves?: ((now: number) => ReadonlyMap<string, ArtOffset>) | undefined;
  readonly idleStepMs?: number | undefined;
  readonly children?: JSX.Element;
  readonly onPick?: ((hit: Hit) => void) | undefined;
  readonly onHover?: ((hit: Hit | undefined, line: string | undefined) => void) | undefined;
  readonly onSiteCardYield?: ((yielded: boolean) => void) | undefined;
  readonly onControls?: ((controls: BlockWorldControls) => void) | undefined;
}

export function PointLine(props: { readonly line: string | undefined }) {
  return (
    <Show when={props.line}>
      <div class="kw-stead-place kw-stead-point" aria-hidden="true">
        <span class="kw-stead-place-words">{props.line}</span>
      </div>
    </Show>
  );
}

export interface BlockWorldControls {
  turn(steps: number): void;
  face(place: SteadPlace): void;
  onStage(place: SteadPlace): Rect | undefined;
  figureOnStage(creature: string): Rect | undefined;
  markOnStage(mark: PorchMark): Rect | undefined;
  townOnStage(): readonly Rect[];
  stageSize(): StageSize;
  side(): string;
  look(): TownLook;
  shownFrom(place: SteadPlace, steps: number): number;
  turning(): boolean;
  seen(creature: string): number | undefined;
}

export interface StageSize {
  readonly width: number;
  readonly height: number;
  readonly foot: number;
}

// What a stage drawing the town small weighs: the town's whole extent at one device pixel per art
// unit, seen from the side it faces, the room it has in CSS pixels, and the display's own pixel
// ratio.
export interface StageFit {
  readonly extent: TownExtent;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export interface StageFraming {
  readonly step?: number;
  readonly pan?: ArtOffset | undefined;
  readonly slab?: number;
  readonly scale: number;
  readonly offset: ArtOffset;
  readonly gliding: boolean;
}

export interface TownLook {
  readonly world: Town;
  readonly motion: CameraMotion;
}

export interface DeviceSize {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export const sceneRefreshMs = 60_000;
export const wellShown = 0.5;

export function deviceSizeOf(cssWidth: number, cssHeight: number, dpr: number): DeviceSize {
  return {
    width: Math.max(1, Math.round(cssWidth * dpr)),
    height: Math.max(1, Math.round(cssHeight * dpr)),
    dpr,
  };
}

export function artPointOf(
  list: DrawList,
  size: DeviceSize,
  cssX: number,
  cssY: number,
): { x: number; y: number } {
  return { x: (cssX * size.dpr) / list.view.scale, y: (cssY * size.dpr) / list.view.scale };
}

export function samePicture(a: Picture | undefined, b: Picture): boolean {
  if (a === undefined) return false;
  if (a.list.quads.length !== b.list.quads.length || a.lights.length !== b.lights.length) {
    return false;
  }
  const before = a.list.view;
  const after = b.list.view;
  if (
    before.width !== after.width ||
    before.height !== after.height ||
    before.scale !== after.scale ||
    before.pan?.x !== after.pan?.x ||
    before.pan?.y !== after.pan?.y
  ) {
    return false;
  }
  return (
    a.list.quads.every((quad, index) => sameQuad(quad, b.list.quads[index])) &&
    a.lights.every((light, index) => {
      const other = b.lights[index];
      return (
        other !== undefined &&
        light.x === other.x &&
        light.y === other.y &&
        light.alpha === other.alpha
      );
    })
  );
}

export function tickAt(now: number, reduced: boolean, stepMs: number = tickMs): number {
  return reduced ? 0 : Math.floor(now / stepMs);
}

export function placeOnStage(
  rects: PlaceRects,
  place: SteadPlace,
  cssPerArt: number,
): Rect | undefined {
  const art = rectOfPlace(rects, place);
  return art === undefined ? undefined : scaled(art, cssPerArt);
}

function scaled(art: ArtRect, cssPerArt: number): Rect {
  return {
    x: Math.round(art.x * cssPerArt),
    y: Math.round(art.y * cssPerArt),
    width: Math.round(art.width * cssPerArt),
    height: Math.round(art.height * cssPerArt),
  };
}

export function siteAt(
  projects: BlockWorldProps["projects"],
  place: SteadPlace | undefined,
): ProjectSite | undefined {
  if (place?.kind !== "project") return undefined;
  const directory = pathKey(place.directory);
  return projects?.[place.creature]?.find((site) => pathKey(site.id) === directory);
}

interface Layout {
  readonly panned: boolean;
  readonly rects: PlaceRects;
  readonly figures: ReadonlyMap<string, ArtRect>;
  readonly marks: ReadonlyMap<PorchMark, ArtRect>;
  readonly cssPerArt: number;
  readonly width: number;
  readonly height: number;
  readonly foot: number;
}

interface Carded {
  readonly site: ProjectSite;
  readonly building: Rect;
  readonly held: boolean;
}

export function BlockWorld(props: BlockWorldProps) {
  let stage: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let room: HTMLSpanElement | undefined;
  let footHeld = 0;
  const herd = herdOnTheStead();
  const leisure = leisureMemory();
  const troupe = createTroupe();
  const windows = windowFades();
  const [refreshedAt, setRefreshedAt] = createSignal(Date.now());
  const [themed, setThemed] = createSignal<Appearance>("night");
  const appearance = (): Appearance => props.light ?? themed();
  const [paintedOnce, setPaintedOnce] = createSignal(false);
  const withheld = createMemo(
    () => (props.holding === true || !paintedOnce() ? unwelcomed(props.world, Date.now()) : []),
    [],
    { equals: sameSlugs },
  );
  const [stances, setStances] = createSignal<Stances>({});
  const [layout, setLayout] = createSignal<Layout>(
    {
      panned: false,
      rects: new Map(),
      figures: new Map(),
      marks: new Map(),
      cssPerArt: 1,
      width: 1,
      height: 1,
      foot: 0,
    },
    { equals: sameLayout },
  );
  const [pointedAt, setPointedAt] = createSignal<SteadPlace>();
  const [pointedCreature, setPointedCreature] = createSignal<string>();
  const [unseen, setUnseen] = createSignal(pageUnseen(stage));
  const hidden = () => props.hidden || unseen();
  const town = createMemo((previous: TownSnapshot | undefined): TownSnapshot => {
    if (hidden() && previous) return previous;
    const world = props.world;
    const now = Math.max(refreshedAt(), Date.now());
    const activity = sceneActivity(world, now, props.workingSince);
    const held = previous?.world;
    if (
      previous &&
      held?.creatures === world.creatures &&
      held.house.offsetMinutes === world.house.offsetMinutes &&
      held.storehouse === world.storehouse &&
      held.landmarks === world.landmarks &&
      held.parcels === world.parcels &&
      held.mills === world.mills &&
      previous.activity === activity
    ) {
      return previous;
    }
    return { world, now, activity };
  });
  const scene = createMemo<BlockScene>((previous) => {
    if (hidden() && previous) return previous;
    return blockScene(without(town().world, withheld()), {
      kit: props.kit,
      appearance: appearance(),
      now: town().now,
      projects: props.projects,
      workingSince: props.workingSince,
      partnerships: props.partnerships,
      temperaments: props.temperaments,
      waiting: props.waiting,
      porch: { quiet: props.quiet !== undefined, note: props.note === true },
      leisure,
      ...props.standing?.world(),
      order: props.order,
      stances: stances(),
    });
  });
  const eyeWanted = (): number => props.eye ?? levelEye;
  let motion: CameraMotion = stillMotion(0, eyeWanted(), props.corners === true);
  const cameraSide = (): string => (motion.corner ? "corner" : sideNameOf(restAngle(motion)));
  const [side, setSide] = createSignal(cameraSide());
  const [description, setDescription] = createSignal("");
  const spoken = () =>
    [
      props.label ?? `the stead seen from the ${side()}`,
      props.needing?.length
        ? `${new Intl.ListFormat("en").format(props.needing)} ${props.needing.length === 1 ? "needs" : "need"} you`
        : undefined,
      ...outsideLines(layout(), props.cardsWithin),
    ]
      .filter(Boolean)
      .join(". ");
  let palette: BlockPalette | undefined;
  let shown: { picture: Picture; theme: string } | undefined;
  let painted: Town | undefined;
  let paintedIn = "";
  let arrival: Arrival | undefined;
  let size: DeviceSize = { width: 1, height: 1, dpr: 1 };
  let lastInputAt = Number.NEGATIVE_INFINITY;
  let hovered: Hit | undefined;
  let hoverLine: string | undefined;
  let pointer: { x: number; y: number } | undefined;
  let marker: HTMLElement | undefined;

  const readTheme = (): BlockPalette => {
    const source = paletteSourceOf(stage ?? document.documentElement);
    setThemed(source.appearance === "light" ? "day" : "night");
    const seen = appearance();
    const made = forcedColorsActive(stage)
      ? forcedBlockPalette(props.kit, seen)
      : resolveBlockPalette(props.kit, seen);
    palette = made;
    return made;
  };
  const paletteNow = (): BlockPalette =>
    palette?.key.startsWith(`${props.kit.id}|${appearance()}|`) ? palette : readTheme();
  const cache = textureCache(paletteNow);
  const frame = document.createElement("canvas");

  const herdContext = (tier: PowerTier, reduced: boolean): StepContext => ({
    visible: !props.hidden && !pageUnseen(stage),
    focused: props.focused,
    fullscreen: false,
    doNotDisturb: props.quiet === "do-not-disturb",
    tier,
    reducedMotion: reduced,
    quietHours: props.quiet === "quiet-hours",
    pointer: undefined,
    gestures: [],
  });

  const footRoom = (): number => {
    const standing = [
      ...(stage?.querySelectorAll<HTMLElement>(":scope > [data-stage-foot]") ?? []),
    ];
    footHeld = Math.max(
      footHeld,
      room?.offsetHeight ?? 0,
      ...standing.map((each) => each.offsetHeight),
    );
    return footHeld;
  };

  const draw = (now: number, tier: PowerTier): FieldPicture => {
    const reduced = reducedMotionActive();
    setStances(herd.step(props.world, now, herdContext(tier, reduced)));
    motion = settled(lifted(motion, eyeWanted(), now, reduced), now);
    const world = scene().world;
    const colours = props.kit.colours[appearance()];
    const idleStepMs = props.idleStepMs ?? tickMs;
    const tick = tickAt(now, reduced, idleStepMs);
    const foot = footRoom();
    const camera = cameraAt(motion, now);
    const framing = {
      corners: motion.corner,
      margin: foot > 0 ? townMargin / 2 : townMargin,
      tight: props.framing === undefined ? undefined : motion.quarter,
      orbit: props.framing !== undefined,
    };
    let framed: StageFraming | undefined;
    if (stage !== undefined) {
      const dpr = devicePixelRatioOf(stage);
      const fit = { width: stage.clientWidth, height: stage.clientHeight - foot, dpr };
      framed = props.framing?.({ ...fit, extent: townExtent(world, camera.eye, framing) });
      size = deviceSizeOf(stage.clientWidth, stage.clientHeight, dpr);
    }
    const kept = Math.min(size.height - 1, Math.round(foot * size.dpr));
    const view = viewOf(world, size.width, size.height - kept, camera.eye, {
      ...framing,
      slab: framed?.slab,
      scale: framed?.scale,
      step: framed?.step,
      pan: framed?.pan,
      offset: framed?.offset,
    });
    if (arrival !== undefined && (reduced || arrived(arrival, now))) {
      releaseArrival(arrival);
      arrival = undefined;
      shown = undefined;
    }
    const nextArrival = reduced ? undefined : arriving(world, camera, view, now);
    if (nextArrival) {
      releaseArrival(arrival);
      arrival = nextArrival;
    }
    const rest = restCamera(motion.quarter, motion.eye, motion.corner);
    const town = troupe.town(world, now, reduced);
    const figuresMoving = reduced ? undefined : props.figureMoves?.(now);
    const list = withFiguresMoved(
      drawList(windows.frame(town, now, reduced), camera, view, tick, colours.haze, {
        focus: props.panTo,
        now: reduced ? undefined : now,
        standing: troupe.standing(town, rest, now, reduced, view.scale),
        lifts:
          arrival === undefined ? undefined : risingCells(arrival.change, now - arrival.startedAt),
      }),
      figuresMoving,
    );
    const picture: Picture = {
      list,
      backdrop: backdropOf(colours, view, list),
      lights: firefliesOf(colours, view, list, tick),
    };
    paint(picture, now);
    setDescription(townLines(list).sort().join(". "));
    painted = world;
    paintedIn = paletteNow().key;
    welcome(world);
    if (!paintedOnce()) setPaintedOnce(true);
    const step = troupe.nextStepAt(now);
    const turning =
      moving(motion, now) ||
      arrival !== undefined ||
      framed?.gliding === true ||
      (figuresMoving?.size ?? 0) > 0;
    const alive = !reduced && (moves(world, now) || windows.active());
    const active = turning || step !== undefined;
    const idle = alive ? (tick + 1) * idleStepMs : undefined;
    const roomForIdle = idle !== undefined && (step === undefined || idle + activeFrameMs <= step);
    const ticking = turning ? now : roomForIdle ? idle : step;
    return {
      nextWakeAt: ticking === undefined ? undefined : earliest(ticking, herd.nextThoughtAt()),
      still: !active && !alive,
      active,
    };
  };

  const arriving = (world: Town, camera: Camera, view: View, now: number): Arrival | undefined => {
    if (painted === undefined || canvas === undefined) return undefined;
    if (paintedIn !== paletteNow().key) return undefined;
    const built = painted === world ? [] : changesBetween(painted, world);
    const change =
      built.find((each) => fresh(each, now)) ??
      props.standing?.arriving(world, now, arrival !== undefined);
    if (change === undefined) return undefined;
    const before = snapshotOf(canvas);
    if (before === undefined) return undefined;
    const settledEye = { angle: camera.angle, eye: motion.eye };
    const ring = arrivalRing(painted, shown?.picture.list.view, world, settledEye, view, change);
    return arrivalOf(change, ring, now, before);
  };

  const fresh = (change: TownChange, now: number): boolean => {
    if (change.kind === "honour") return true;
    if (change.kind === "council") return true;
    const heard =
      change.kind === "creature"
        ? Date.parse(props.world.creatures[change.creature]?.workshop.raisedAt ?? "")
        : props.projects?.[change.creature]?.find((site) => site.id === change.project)?.heardAt;
    return heard !== undefined && now - heard < freshMs;
  };

  const paint = (picture: Picture, now: number): void => {
    if (canvas === undefined) return;
    const colours = paletteNow();
    if (
      arrival === undefined &&
      shown !== undefined &&
      shown.theme === colours.key &&
      samePicture(shown.picture, picture)
    ) {
      shown.picture = picture;
      refreshPoint();
      return;
    }
    if (frame.width !== size.width) frame.width = size.width;
    if (frame.height !== size.height) frame.height = size.height;
    const context = frame.getContext("2d");
    const next = {
      panned: picture.list.view.pan !== undefined,
      rects: withLineRects(placeRectsOf(picture.list), picture.list, scene().world),
      figures: figureRectsOf(picture.list, "body"),
      marks: markRectsOf(picture.list),
      cssPerArt: picture.list.view.scale / size.dpr,
      width: size.width / size.dpr,
      height: size.height / size.dpr,
      foot: Math.max(0, size.height - picture.list.view.height) / size.dpr,
    };
    if (context !== null) {
      const crop = picture.list.view.pan && props.cardsWithin;
      const pixels = (n: number) => Math.round(n * size.dpr);
      paintPicture(
        context,
        picture,
        colours,
        cache,
        crop && {
          x: pixels(crop.x),
          y: pixels(crop.y),
          width: pixels(crop.width),
          height: pixels(crop.height),
        },
      );
      paintTheFoot(context, picture.list.view, size, colours.background);
      if (arrival !== undefined) {
        const glow = colours.colourOf("lampHi", undefined) ?? colours.background;
        paintArrival(context, arrival, now, picture.list.view.scale, glow);
      }
      presentFrame(canvas, frame, size.dpr);
    }
    shown = { picture, theme: colours.key };
    setLayout(next);
    refreshPoint();
  };

  const loop = steadField(
    browserFieldHost(() => stage),
    {
      stage: () => stage,
      hidden: () => props.hidden || pageUnseen(stage),
      resting: () => !props.focused,
      lastInputAt: () => lastInputAt,
    },
    draw,
  );

  const nudge = (): void => {
    lastInputAt = Date.now();
    setSide(cameraSide());
    loop.request();
  };
  const turn = (steps: number): void => {
    motion = turned(motion, steps, Date.now(), reducedMotionActive());
    nudge();
  };
  const onStage = (place: SteadPlace): Rect | undefined => {
    const { rects, cssPerArt } = layout();
    return placeOnStage(rects, place, cssPerArt);
  };
  const figureOnStage = (creature: string): Rect | undefined => {
    const { figures, cssPerArt } = layout();
    const art = figures.get(creature);
    return art === undefined ? undefined : scaled(art, cssPerArt);
  };
  const markOnStage = (mark: PorchMark): Rect | undefined => {
    const { marks, cssPerArt } = layout();
    const art = marks.get(mark);
    return art === undefined ? undefined : scaled(art, cssPerArt);
  };
  const townOnStage = (): readonly Rect[] => {
    const { rects, cssPerArt } = layout();
    return [...rects.values()].map((art) => scaled(art, cssPerArt));
  };
  const onPage = (place: SteadPlace): Rect | undefined => {
    if (stage === undefined || props.hidden || pageUnseen(stage)) return undefined;
    if (stage.ownerDocument !== document) return undefined;
    const within = onStage(place);
    if (within === undefined) return undefined;
    const frame = stage.getBoundingClientRect();
    return clipped(
      { x: frame.left + within.x, y: frame.top + within.y, ...sizeOf(within) },
      { x: frame.left, y: frame.top, width: frame.width, height: frame.height },
    );
  };
  const face = (place: SteadPlace): void => {
    const world = scene().world;
    const shown = (steps: number): number =>
      shownShare(world, restCamera(motion.quarter + steps, motion.eye, motion.corner), (item) =>
        samePlace(item.target === undefined ? undefined : placeOfTarget(item.target), place),
      );
    const here = shown(0);
    if (here >= wellShown) return;
    const [best] = [1, -1, 2]
      .map((steps) => ({ steps, share: shown(steps) }))
      .sort((a, b) => b.share - a.share);
    if (best !== undefined && best.share > here) turn(best.steps);
  };
  const shownFrom = (place: SteadPlace, steps: number): number =>
    shownShare(
      scene().world,
      restCamera(motion.quarter + steps, motion.eye, motion.corner),
      (item) =>
        samePlace(item.target === undefined ? undefined : placeOfTarget(item.target), place),
    );
  const turning = (): boolean => moving(motion, Date.now());
  const seen = (creature: string): number | undefined => {
    const now = Date.now();
    const reduced = reducedMotionActive();
    const rest = restCamera(motion.quarter, motion.eye, motion.corner);
    const town = troupe.town(scene().world, now, reduced);
    const standing = troupe.standing(town, rest, now, reduced, shown?.picture.list.view.scale);
    const eye = axesOf(cameraAt(motion, now));
    return aspectShown(town, standing, eye, tickAt(now, reduced), creature);
  };
  props.onControls?.({
    turn,
    face,
    onStage,
    figureOnStage,
    markOnStage,
    townOnStage,
    stageSize: () => roomForCards(layout(), props.cardsWithin),
    side,
    shownFrom,
    turning,
    seen,
    look: () => ({ world: scene().world, motion }),
  });

  const cardStage = createMemo(() => ({
    ...layout(),
    ...roomForCards(layout(), props.cardsWithin),
    taken: props.keepClear,
  }));
  const carded = createMemo((): Carded | undefined => {
    const pointed = pointedAt();
    const place = pointed?.kind === "project" ? pointed : props.held;
    const site = siteAt(props.projects, place);
    const building = place === undefined || site === undefined ? undefined : onStage(place);
    return site === undefined || building === undefined
      ? undefined
      : { site, building, held: samePlace(place, props.held) };
  });
  const point = (hit?: Hit, line?: string): void => {
    if (line === hoverLine && sameHit(hit, hovered)) return;
    hoverLine = line;
    hovered = hit;
    setPointedAt(hit === undefined ? undefined : placeOfTarget(hit.target));
    setPointedCreature(hit?.target.kind === "creature" ? hit.target.creature : undefined);
    props.onHover?.(hit, line);
  };

  const under = (event: MouseEvent) => {
    if (shown === undefined || canvas === undefined) return;
    if (event.target instanceof Element && event.target.closest(".kw-town-mark[data-edge]")) return;
    if (
      event.target !== canvas &&
      !(event.target instanceof Element && event.target.closest(".kw-town-mark"))
    )
      return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const crop = shown.picture.list.view.pan && props.cardsWithin;
    if (crop && (x < crop.x || y < crop.y || x >= crop.x + crop.width || y >= crop.y + crop.height))
      return undefined;
    return { x, y };
  };

  const refreshPoint = (): void => {
    if (!shown) return;
    const mark = marker?.isConnected
      ? workMarkLine(marker.dataset.state ?? "", marker.dataset.edge)
      : undefined;
    if (marker?.dataset.edge) {
      point(undefined, mark);
      return;
    }
    if (!pointer) {
      if (!marker) return;
      const quad =
        marker.isConnected && marker.dataset.mark
          ? shown.picture.list.quads.find((q) => q.hit?.meaning === marker?.dataset.mark)
          : undefined;
      point(quad?.hit, quad?.caption?.line);
      return;
    }
    const { list } = shown.picture;
    const { x, y } = artPointOf(list, size, pointer.x, pointer.y);
    const underPointer = pointAt(list, x, y);
    point(underPointer?.hit, mark ?? underPointer?.line);
  };
  const leave = (): void => {
    pointer = undefined;
    marker = undefined;
    point();
  };
  const pointUnder = (event: PointerEvent): void => {
    lastInputAt = Date.now();
    pointer = under(event);
    const target = event.target;
    marker =
      target instanceof Element
        ? (target.closest<HTMLElement>(".kw-town-mark, .kw-stead-porch-mark") ?? undefined)
        : undefined;
    if (pointer || marker) refreshPoint();
    else leave();
  };

  createEffect(() => {
    if (hidden()) leave();
  });

  const rethemed = (): void => {
    readTheme();
    loop.request();
  };

  onMount(() => {
    setUnseen(pageUnseen(stage));
    readTheme();
    loop.redraw();
    const stops = [
      watchTheme(rethemed, stage),
      watchMedia(forcedColorsQuery, rethemed, stage),
      watchMedia(reducedMotionQuery, () => loop.request(), stage),
      stage === undefined ? nothing : watchSize(stage, () => loop.request()),
      watchVisibility(stage, () => {
        setUnseen(pageUnseen(stage));
        loop.request();
      }),
      props.board?.stand({ onPage }) ?? nothing,
    ];
    onCleanup(() => {
      for (const stop of stops) stop();
    });
  });
  createEffect(
    on([hidden, town, refreshedAt, pointedAt, () => props.held], () => {
      if (hidden()) return;
      const now = Date.now();
      const change = nextSceneChange(props.world, now, props.workingSince);
      const card = pointedAt() || props.held ? now + sceneRefreshMs : undefined;
      const due = earliest(change, card);
      if (due === undefined) return;
      const timer = setTimeout(
        () => setRefreshedAt(Date.now()),
        Math.min(2_147_483_647, due - now),
      );
      onCleanup(() => clearTimeout(timer));
    }),
  );
  createEffect(
    on(
      [
        scene,
        () => props.hidden,
        () => props.focused,
        () => props.held,
        () => props.panTo,
        () => props.framing,
        () => props.figureMoves,
      ],
      () => loop.request(),
      { defer: true },
    ),
  );
  createEffect(on([() => props.kit, () => props.light], rethemed, { defer: true }));
  createEffect(on(() => props.eye, nudge, { defer: true }));
  createEffect(
    on(
      () => props.corners === true,
      (corner) => {
        motion = cornered(motion, corner, Date.now(), reducedMotionActive());
        nudge();
      },
      { defer: true },
    ),
  );
  onCleanup(loop.stop);
  onCleanup(() => releaseArrival(arrival));

  return (
    <div
      class="kw-stead-block"
      ref={stage}
      hidden={props.hidden}
      role="application"
      aria-roledescription="block world"
      aria-label={spoken()}
      aria-description={[
        props.label ? undefined : "left and right arrows turn it",
        description(),
        ...(props.markLines ?? []),
      ]
        .filter(Boolean)
        .join(". ")}
      data-side={side()}
      data-kit={props.kit.id}
      style={{
        "--kw-town-art-pixel": `${layout().cssPerArt}px`,
        "--kw-town-ink": props.kit.colours[appearance()].roles.ink,
        "--kw-town-paper": props.kit.colours[appearance()].roles.paper,
      }}
      onPointerMove={pointUnder}
      onPointerLeave={leave}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || (!hovered && !hoverLine)) return;
        event.preventDefault();
        leave();
      }}
      onClick={(event) => {
        const at = under(event);
        if (!at || !shown) return;
        const { list } = shown.picture;
        const { x, y } = artPointOf(list, size, at.x, at.y);
        const hit = hitAt(list, x, y);
        if (hit !== undefined) props.onPick?.(hit);
      }}
    >
      <canvas class="kw-stead-block-canvas" ref={canvas} />
      <span class="kw-stead-block-room" ref={room} aria-hidden="true" />
      {props.children}
      <Show when={carded()}>
        {(card) => (
          <SiteCard
            site={card().site}
            building={card().building}
            stage={cardStage()}
            held={card().held}
            now={refreshedAt()}
            onYield={props.onSiteCardYield}
          />
        )}
      </Show>
      <GreenCard
        standing={props.standing}
        pointed={pointedAt()}
        held={props.held}
        onStage={onStage}
        stage={cardStage()}
        now={refreshedAt()}
      />
      <GatheringCards
        town={scene().world}
        creatures={props.world.creatures}
        projects={props.projects}
        waiting={props.waiting}
        pointed={pointedAt()}
        pointedCreature={pointedCreature()}
        held={props.held}
        stage={cardStage()}
      />
    </div>
  );
}

// A town drawn as the ground of a larger stage keeps its cards in the room it has to itself.
function roomForCards(stage: StageSize, within: Rect | undefined): StageSize {
  if (within === undefined) return { width: stage.width, height: stage.height, foot: stage.foot };
  return {
    width: Math.min(stage.width, within.x + within.width),
    height: Math.min(stage.height, within.y + within.height),
    foot: stage.foot,
  };
}

const welcomed = new Set<string>();

function unwelcomed(world: HabitatState, now: number): string[] {
  return Object.values(world.creatures)
    .filter(
      (creature) =>
        !welcomed.has(creature.slug) &&
        creature.workshop.boardedAt === undefined &&
        now - Date.parse(creature.workshop.raisedAt) < freshMs,
    )
    .map((creature) => creature.slug);
}

function without(world: HabitatState, slugs: readonly string[]): HabitatState {
  if (slugs.length === 0) return world;
  const creatures = { ...world.creatures };
  for (const slug of slugs) delete creatures[slug];
  return { ...world, creatures };
}

function welcome(town: Town): void {
  for (const member of town.cast) welcomed.add(member.slug);
  for (const walker of town.walkers) {
    if (walker.target?.kind === "creature") welcomed.add(walker.target.creature);
  }
}

interface TownSnapshot {
  readonly world: HabitatState;
  readonly now: number;
  readonly activity: string;
}

function sameSlugs(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((slug, index) => slug === other[index]);
}

function paintTheFoot(
  context: CanvasRenderingContext2D,
  view: View,
  size: DeviceSize,
  background: string,
): void {
  if (size.height <= view.height) return;
  context.fillStyle = background;
  context.fillRect(0, view.height, size.width, size.height - view.height);
}

function earliest(...wakes: readonly (number | undefined)[]): number | undefined {
  const known = wakes.filter((wake): wake is number => wake !== undefined);
  return known.length === 0 ? undefined : Math.min(...known);
}

function sizeOf(rect: Rect): Pick<Rect, "width" | "height"> {
  return { width: rect.width, height: rect.height };
}

function clipped(rect: Rect, frame: Rect): Rect | undefined {
  const left = Math.max(rect.x, frame.x);
  const top = Math.max(rect.y, frame.y);
  const right = Math.min(rect.x + rect.width, frame.x + frame.width);
  const bottom = Math.min(rect.y + rect.height, frame.y + frame.height);
  if (right <= left || bottom <= top) return undefined;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function outsideLines(layout: Layout, within: Rect | undefined): string[] {
  if (!layout.panned) return [];
  const frame = within ?? { x: 0, y: 0, width: layout.width, height: layout.height - layout.foot };
  const lines: string[] = [];
  for (const [what, rects] of [
    ["creature", layout.figures],
    ["place", layout.rects],
  ] as const) {
    let count = 0;
    for (const rect of rects.values()) {
      if (!clipped(scaled(rect, layout.cssPerArt), frame)) count++;
    }
    if (count) lines.push(`${count} ${what}${count === 1 ? "" : "s"} offscreen`);
  }
  return lines;
}

function sameLayout(one: Layout, other: Layout): boolean {
  if (one.panned !== other.panned) return false;
  if (one.cssPerArt !== other.cssPerArt || one.width !== other.width) return false;
  if (one.height !== other.height || one.foot !== other.foot) return false;
  return (
    sameRects(one.rects, other.rects) &&
    sameRects(one.figures, other.figures) &&
    sameRects(one.marks, other.marks)
  );
}

function sameRects<Key>(one: ReadonlyMap<Key, ArtRect>, other: ReadonlyMap<Key, ArtRect>): boolean {
  if (one.size !== other.size) return false;
  for (const [key, rect] of one) {
    const held = other.get(key);
    if (
      held === undefined ||
      held.x !== rect.x ||
      held.y !== rect.y ||
      held.width !== rect.width ||
      held.height !== rect.height
    )
      return false;
  }
  return true;
}

function sameQuad(a: Quad, b: Quad | undefined): boolean {
  return (
    b !== undefined &&
    paintKey(a) === paintKey(b) &&
    a.ramp === b.ramp &&
    a.light === b.light &&
    a.fog === b.fog &&
    a.haze === b.haze &&
    a.width === b.width &&
    a.height === b.height &&
    a.matrix.every((value, index) => value === b.matrix[index])
  );
}

function paintKey(quad: Quad): string {
  return "texture" in quad.paint ? quad.paint.texture.key : `fill ${quad.paint.fill}`;
}

function sameHit(a: Hit | undefined, b: Hit | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function watchVisibility(pane: Node | undefined, react: () => void): () => void {
  const stopConsole = onConsoleShownChange(react);
  const stopPage = inWindowOf(pane ?? document, (realm) => {
    realm.document.addEventListener("visibilitychange", react);
    return () => realm.document.removeEventListener("visibilitychange", react);
  });
  return () => {
    stopConsole();
    stopPage();
  };
}
