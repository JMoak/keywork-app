import { type Axes, axesOf, betweenStops, type Camera, raisedEye } from "./camera.ts";
import { carriersAt } from "./carrier.ts";
import { castItems, standingFor, walkerParts } from "./cast.ts";
import { deliveriesAt, deliveryTick } from "./delivery.ts";
import { figureMatrix, figurePixel } from "./figure-art.ts";
import { gridOffset, panToFocus, rasterView, sideMargin, townFit, wholeScale } from "./grid.ts";
import { crossingMs } from "./handoffs.ts";
import { elevation, stagger, streetOf } from "./kits/sketch/street.ts";
import { machinePoint } from "./map/front.ts";
import { type Caption, captionQuads, type Detail, islandLine } from "./meanings.ts";
import {
  type BlockWorld,
  type Box,
  type Cell,
  type CrownPart,
  cellAt,
  cellKey,
  cellPitch,
  type FaceKey,
  type FacePaint,
  frontOnGrid,
  type Grid,
  type Item,
  movedPart,
  type Part,
  type Point,
  type QuadPaint,
  type RampKey,
  type Side,
  type Sprite,
  type Staging,
  sideOnGrid,
  type Target,
  type Walker,
  type WorldBounds,
} from "./model.ts";
import type { ArtRect, PlaceRects } from "./places.ts";
import { seenThrough } from "./seen-through.ts";
import type { Silhouette } from "./silhouette.ts";
import { streetProjectors } from "./street-cast.ts";
import { type IndexedTexture, paintTexture, textureMemo } from "./texture.ts";
import { tradeAt, trading } from "./trade.ts";

const windDuringActivity = true;

export type Affine = readonly [number, number, number, number, number, number];

export interface Hit {
  readonly target: Target;
  readonly side?: Side;
  readonly meaning?: string;
}

export interface Quad {
  caption?: Caption;
  readonly detail?: Detail;
  readonly figure?: true;
  readonly visible?: IndexedTexture;
  readonly halo?: number;
  readonly matrix: Affine;
  readonly width: number;
  readonly height: number;
  readonly paint: QuadPaint;
  readonly ramp: RampKey | undefined;
  readonly light: FaceKey | undefined;
  readonly fog: number;
  readonly haze: number;
  readonly hit: Hit | undefined;
}

export interface View {
  readonly step?: number | undefined;
  readonly pan?: ArtOffset | undefined;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly slab: number;
  readonly corners?: boolean | undefined;
  readonly offset?: ArtOffset | undefined;
  /** The room left beside and below the town, in art units, for what stands past its end. */
  readonly spare?: ArtOffset | undefined;
  /** The town as it really stands from here. Without it, a view leaves the room any turn could need. */
  readonly seen?: Silhouette | undefined;
}

// How far the town is drawn from the middle of the view, in art units, for a view that shows
// only part of it.
export interface ArtOffset {
  readonly x: number;
  readonly y: number;
}

export interface Framing {
  readonly step?: number | undefined;
  readonly pan?: ArtOffset | undefined;
  readonly orbit?: boolean;
  readonly tight?: number | undefined;
  readonly slab?: number | undefined;
  readonly corners?: boolean | undefined;
  readonly margin?: number | undefined;
  readonly scale?: number | undefined;
  readonly offset?: ArtOffset | undefined;
  readonly spare?: ArtOffset | undefined;
  readonly seen?: Silhouette | undefined;
}

export const townMargin = 6;

export interface Pivot {
  readonly x: number;
  readonly y: number;
  readonly rest: boolean;
}

export interface DrawList {
  readonly beyond?: PlaceRects;
  // Creatures a cropped view would have cut at its edge, left out of the drawing and kept here
  // just past that edge, so their marks still point to them.
  readonly beyondFigures?: ReadonlyMap<string, ArtRect>;
  readonly view: View;
  readonly pivot: Pivot;
  readonly quads: readonly Quad[];
  readonly atRest: boolean;
}

export interface DrawUnit {
  readonly cell: Cell;
  readonly item: Item | undefined;
  readonly quads: readonly Quad[];
  readonly through?: true;
}

export type Projector = (x: number, y: number, z: number) => readonly [number, number];

export const hazeReach = 4;

export function viewOf(
  world: BlockWorld,
  deviceWidth: number,
  deviceHeight: number,
  eye: number,
  framing: Framing = {},
): View {
  const extent = townExtent(world, eye, framing);
  const { depth, slab } = extent;
  const { scale, pan } =
    framing.scale === undefined
      ? townFit(extent, deviceWidth, deviceHeight)
      : { scale: wholeScale(framing.scale, extent.hasFigures), pan: framing.pan };
  const corners = framing.orbit || framing.corners === true;
  const offset = framing.offset && gridOffset(framing.offset, scale);
  return {
    scale,
    width: deviceWidth,
    height: deviceHeight,
    depth,
    slab,
    corners,
    offset,
    pan,
    step: framing.step,
    spare: framing.spare,
    seen: framing.seen,
  };
}

export interface TownExtent {
  readonly hasFigures?: boolean;
  readonly sideMargin?: number;
  readonly street?: boolean;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly slab: number;
  readonly tall: number;
}

// The device pixels the whole town takes at one pixel per art unit, its margins included, and how
// tall it stands from its highest point to the foot of its slab.
export function townExtent(world: BlockWorld, eye: number, framing: Framing = {}): TownExtent {
  const hasFigures = world.cast.length > 0 || world.walkers.length > 0;
  if (world.mapFront) {
    const { width, above, below } = world.mapFront;
    return {
      hasFigures,
      width,
      height: above + below,
      depth: width,
      slab: below,
      tall: above + below,
      sideMargin: 0,
    };
  }
  const { minX, maxX, minZ, maxZ, slab } = world.bounds;
  const across = maxX - minX;
  const deep = maxZ - minZ;
  const tight = framing.tight;
  const street = eye === 0 ? world.street : undefined;
  const diameter = street?.width ?? Math.hypot(across, deep);
  const face = tight === undefined ? Math.max(across, deep) : tight % 2 === 0 ? across : deep;
  const side = tight === undefined ? Math.max(across, deep) : tight % 2 === 0 ? deep : across;
  const wide = framing.orbit || street ? diameter : face;
  const depth = framing.orbit ? diameter : side;
  const floor = framing.slab ?? street?.depth ?? slab;
  const corners = framing.orbit || framing.corners === true;
  const tall =
    (street?.rise ?? 0) + riseOf(world.bounds, depth, eye, corners) + floor + (depth / 2) * eye;
  const margin = framing.margin ?? townMargin;
  const sides = framing.orbit ? sideMargin : 2 * sideMargin;
  return {
    hasFigures,
    street: !!street,
    width: wide + sides,
    sideMargin: sides,
    height: tall + margin,
    depth,
    slab: floor,
    tall,
  };
}

export function riseOf(bounds: WorldBounds, depth: number, eye: number, corners = false): number {
  const boxed = bounds.height + (depth / 2) * eye;
  if (bounds.skyline === undefined) return boxed;
  const seen = bounds.skyline.map(
    (tall) => tall.reach + (corners ? tall.fromACorner : tall.fromASide) * eye,
  );
  return Math.min(boxed, Math.max(...seen));
}

export function pivotOf(world: BlockWorld, camera: Camera, view: View): Pivot {
  if (world.mapFront) {
    const { above, below } = world.mapFront;
    return {
      x: Math.round(view.width / view.scale / 2 + (view.offset?.x ?? 0)),
      y: Math.round(view.height / view.scale / 2 + (above - below) / 2 + (view.offset?.y ?? 0)),
      rest: true,
    };
  }
  const { c, s, k } = axesOf(camera);
  const rest = (c === 0 || s === 0) && (k === 0 || k === 0.5);
  const top = view.seen
    ? -view.seen.above
    : -riseOf(world.bounds, view.depth, k, view.corners) -
      (k === 0 ? (world.street?.rise ?? 0) : 0);
  const bottom = view.seen?.below ?? view.slab + (view.depth / 2) * k;
  const aside = asideOf(world, { c, s, k }, view.spare);
  const x = view.width / view.scale / 2 + (view.offset?.x ?? 0) - aside.x;
  const y =
    view.height / view.scale / 2 -
    (top + bottom) / 2 +
    (view.offset?.y ?? 0) -
    (view.seen ? 0 : aside.y);
  const snap = rest || (k === 0 && world.street !== undefined);
  if (!snap) return { x, y, rest };
  const origin = view.offset
    ? gridOffset({ x, y }, view.scale)
    : { x: Math.round(x), y: Math.round(y) };
  return { ...origin, rest };
}

/**
 * How far the town gives way to the market past its end, so that both stand in the middle of a view
 * with room for them. It takes only spare room: in a pane without any, the town stands where it
 * would with no market, and the market is what the edge crops.
 */
function asideOf(world: BlockWorld, { c, s, k }: Axes, spare: ArtOffset | undefined): ArtOffset {
  const { street } = world;
  if (!street?.overhang || !spare) return { x: 0, y: 0 };
  const raised = Math.min(1, k / raisedEye);
  const level = Math.min(street.overhang, spare.x) * c ** 5;
  const across = Math.min(cellPitch * Math.abs(c), spare.x) * Math.sign(c);
  const down = Math.min(cellPitch * Math.abs(s) * k, spare.y) * Math.sign(s);
  return { x: (level + (across - level) * raised) / 2, y: (down * raised) / 2 };
}

export function drawList(
  world: BlockWorld,
  camera: Camera,
  view: View,
  tick = 0,
  haze = 0,
  staging: Staging = {},
): DrawList {
  world = deliveriesAt(world, staging.now);
  const raster = rasterView(view);
  const pivot = pivotOf(world, camera, raster);
  const units = drawUnits(world, camera, raster, tick, haze, staging);
  const quads = units.flatMap((unit) => unit.quads);
  const list = panToFocus(
    listOf(quads, raster, pivot),
    staging.focus,
    units,
    world.street && !betweenStops(camera)
      ? camera.eye === 0
        ? world.street.width
        : raster.depth
      : undefined,
  );
  return raster === view ? list : { ...list, view };
}

export function listOf(quads: Quad[], view: View, pivot: Pivot): DrawList {
  return { view, pivot, quads, atRest: pivot.rest };
}

export function drawUnits(
  world: BlockWorld,
  camera: Camera,
  view: View,
  tick = 0,
  haze = 0,
  staging: Staging = {},
): DrawUnit[] {
  if (world.mapFront)
    return mapUnits(world.mapFront, pivotOf(world, camera, view), view, tick, haze);
  const axes = axesOf(camera);
  const point = projectorOf(world, camera, view);
  const cells = cellOrder(world.cells, axes);
  const ambient = staging.ambient ?? tick;
  const windTick = windDuringActivity && ambient && moves(world, staging.now) ? ambient : 0;
  const pivot = pivotOf(world, camera, view);
  const street = streetOf(world, pivot, axes, view.slab);
  const standing = staging.standing ?? standingFor(world, camera, view.scale);
  const moving = byCell(world, [
    ...walkersNow(world, axes, staging.now ?? 0),
    ...castItems(world, standing, axes, staging.now, tick).map((item) => ({
      item,
      tries: [item, ...beside(item, axes)],
    })),
  ]);
  const places = streetProjectors(world, moving, standing, point, pivot, view, street?.width);
  const farthest = Math.max(...cells.map((cell) => cellDepth(cell, axes)));
  const turning = betweenStops(camera);
  const kerb = (farthest + 1) * cellPitch;
  const units = cells.flatMap((cell): DrawUnit[] => {
    const share = Math.min(1, (farthest - cellDepth(cell, axes)) / hazeReach);
    const hazed = (turning ? Math.round(share * 16) / 16 : share) * haze * (street ? 0.36 : 1);
    const ground: Quad[] = [];
    if (street && cell === cells[0]) ground.push(street);
    for (const box of street ? [] : cell.ground) {
      pushBox(
        ground,
        point,
        axes,
        world.illumination?.surfaces.get(box) ?? box,
        cell.fog,
        hazed,
        undefined,
        undefined,
      );
    }
    captionQuads(ground, world.words, cell);
    const items = itemOrder([...cell.items, ...(moving.get(cell) ?? [])], axes);
    if (world.illumination?.night === false) {
      for (const item of items) {
        const shadow = castShadow(item, places.get(item) ?? point, axes, !!street, view.scale);
        if (shadow) ground.push(shadow);
      }
    }
    return [
      {
        cell:
          street && cell === cells[0] ? { ...cell, ground: cells.flatMap((c) => c.ground) } : cell,
        item: undefined,
        quads: ground,
      },
      ...items.map((item) => {
        const quads: Quad[] = [];
        const drop = street ? lane(item) : 0;
        const project = places.get(item) ?? point;
        const here: Projector = drop ? (x, y, z) => project(x, y - drop, z) : project;
        for (const part of item.parts) {
          const lit = "box" in part && world.illumination?.surfaces.get(part.box);
          pushPart(
            quads,
            here,
            axes,
            lit ? { box: lit } : part,
            item,
            cell.fog,
            hazed,
            tick,
            view.scale,
            windTick,
            ambient,
          );
        }
        for (const crowned of crownOrder(item.crown ?? [], axes)) {
          pushPart(
            quads,
            here,
            axes,
            crowned.part,
            item,
            cell.fog,
            hazed,
            tick,
            view.scale,
            windTick,
            ambient,
          );
        }
        captionQuads(quads, world.words, cell, item);
        if (!drop) return { cell, item, quads };
        const advance = kerb + drop - depthOf(item, axes);
        const parts = item.parts.map((part) =>
          movedPart(part, advance * axes.s, advance * axes.c, -drop),
        );
        return { cell, item: { ...item, parts }, quads };
      }),
    ];
  });
  if (street) units.sort((a, b) => lane(a.item) - lane(b.item));
  if (staging.now !== undefined && world.transfers?.length && cells[0]) {
    const quads = carriersAt(world, staging.now, point, street ? pivot.x : undefined, view.scale);
    if (quads.length) units.push({ cell: cells[0], item: undefined, quads });
  }
  if (staging.now !== undefined && world.trade && cells[0]) {
    const { behind, before } = tradeAt(world.trade, staging.now, point, view, axes.k === 0);
    if (behind.length) units.unshift({ cell: cells[0], item: undefined, quads: behind });
    if (before.length) units.push({ cell: cells[0], item: undefined, quads: before });
  }
  const lifted = staging.lifts === undefined ? units : raised(units, staging.lifts);
  return seenThrough(lifted);
}

function mapUnits(
  map: NonNullable<BlockWorld["mapFront"]>,
  pivot: Pivot,
  view: View,
  tick: number,
  haze: number,
): DrawUnit[] {
  const front = { angle: 0, eye: 0 };
  const axes = axesOf(front);
  const islands = map.islands.map(({ x, y, parts, cell, land }) => {
    const quads: Quad[] = [];
    const item = { what: "island", x: 0, z: 0, parts };
    const point: Projector = (u, v) => [pivot.x + x + u, pivot.y + y - v];
    for (const part of parts) {
      const start = quads.length;
      pushPart(quads, point, axes, part, item, cell.fog, 0, tick, view.scale);
      for (const quad of quads.slice(start))
        quad.caption = { line: islandLine(land, part === parts[0]) };
    }
    return { cell, item, quads };
  });
  const home = deliveriesAt(map.home);
  const homeView = { ...view, slab: home.street?.depth ?? home.bounds.slab };
  const origin = pivotOf(home, front, homeView);
  const offset = { x: view.offset?.x ?? 0, y: (view.offset?.y ?? 0) + pivot.y - origin.y };
  const town = drawUnits(home, front, { ...homeView, offset }, tick, haze).filter(
    (u) => !u.item?.what.endsWith("sign"),
  );
  if (map.local) {
    const line = islandLine(map.local, false);
    for (const unit of town) {
      if (unit.item) continue;
      for (const quad of unit.quads) if (quad.caption) quad.caption = { ...quad.caption, line };
    }
  }
  return [...islands, ...town];
}

export function projectorOf(world: BlockWorld, camera: Camera, view: View): Projector {
  const axes = axesOf(camera);
  const pivot = pivotOf(world, camera, view);
  if (world.mapFront) {
    const map = world.mapFront;
    return (x, y, z) => {
      const island = machinePoint(map, x, z);
      return [pivot.x + (island?.x ?? 0), pivot.y + (island?.y ?? 0) - y];
    };
  }
  const center = {
    x: (world.bounds.minX + world.bounds.maxX) / 2,
    z: (world.bounds.minZ + world.bounds.maxZ) / 2,
  };
  return (x, y, z) => {
    const dx = x - center.x;
    const dz = z - center.z;
    return [
      pivot.x + dx * axes.c - dz * axes.s + (world.street ? stagger(world.street, x, z, axes) : 0),
      pivot.y -
        y -
        (world.street && !axes.k ? elevation(world.street, z) : 0) +
        (dx * axes.s + dz * axes.c) * axes.k,
    ];
  };
}

export function cellOrder(cells: readonly Cell[], axes: Axes): Cell[] {
  const zs = axes.c >= 0 ? 1 : -1;
  const xs = axes.s >= 0 ? 1 : -1;
  return [...cells].sort((a, b) => (a.cz - b.cz) * zs || (a.cx - b.cx) * xs);
}

export function itemOrder(items: readonly Item[], axes: Axes): Item[] {
  return [...items].sort((a, b) => depthOf(a, axes) - depthOf(b, axes));
}

export function depthOf(point: { readonly x: number; readonly z: number }, axes: Axes): number {
  return point.x * axes.s + point.z * axes.c;
}

export function walkerAt(walker: Walker, tick: number): Point {
  const legs = walker.path.slice(1).map((to, index) => {
    const from = walker.path[index] ?? to;
    return Math.abs(to.x - from.x) + Math.abs(to.z - from.z);
  });
  const total = legs.reduce((sum, leg) => sum + leg, 0);
  if (total === 0) return walker.path[0] ?? { x: 0, z: 0 };
  let travelled = Math.max(0, Math.min(total, tick * walker.pace));
  let leg = 0;
  while (leg < legs.length - 1 && travelled > (legs[leg] ?? 0)) {
    travelled -= legs[leg] ?? 0;
    leg += 1;
  }
  const from = walker.path[leg] ?? { x: 0, z: 0 };
  const to = walker.path[leg + 1] ?? from;
  const length = legs[leg] ?? 0;
  const share = length === 0 ? 0 : travelled / length;
  return {
    x: Math.round(from.x + (to.x - from.x) * share),
    z: Math.round(from.z + (to.z - from.z) * share),
  };
}

export function frameIndex(sprite: Sprite, tick: number): number {
  if (tick === 0 && sprite.rest !== undefined) return sprite.rest;
  if (sprite.sequence.length === 0) return 0;
  const length = sprite.sequence.length;
  return sprite.sequence[(((tick + sprite.phase) % length) + length) % length] ?? 0;
}

export function moves(world: BlockWorld, now?: number): boolean {
  if (now !== undefined && world.transfers?.some((t) => t.sent <= now && now < t.sent + crossingMs))
    return true;
  if (now !== undefined && trading(world.trade, now)) return true;
  world = deliveriesAt(world, now);
  if (world.walkers.length > 0 && !world.mapFront) return true;
  const animated = (part: Part): boolean => "sprite" in part && part.sprite.ambient === true;
  if (world.mapFront)
    return moves(world.mapFront.home) || world.mapFront.islands.some((i) => i.parts.some(animated));
  const stirring = (part: Part): boolean => "sprite" in part && part.sprite.sequence.length > 1;
  if (
    world.cast.some(
      ({ parts, cue }) =>
        parts.some(stirring) ||
        (cue &&
          cue.index === undefined &&
          now !== undefined &&
          (cue.putDown ?? cue.from) <= now &&
          now < cue.until),
    )
  )
    return true;
  return world.cells.some((cell) =>
    cell.items.some(
      (item) => item.parts.some(animated) || item.crown?.some((c) => animated(c.part)),
    ),
  );
}

const shadows = textureMemo(128);

function castShadow(
  item: Item,
  point: Projector,
  axes: Axes,
  street: boolean,
  scale: number,
): Quad | undefined {
  const kind = item.what;
  const lamp = kind === "road-lamp",
    creature = kind === "creature",
    tree = kind === "tree";
  const foundations = item.parts.flatMap((part) =>
    "box" in part && part.box.y0 === 0 ? [part.box] : [],
  );
  if (!lamp && !creature && !tree && !foundations.length) return;
  const [x, y] = point(item.x, 0, item.z);
  const width = lamp
    ? 4
    : tree
      ? 12
      : creature
        ? Math.max(
            8,
            ...item.parts.map((part) =>
              "sprite" in part
                ? (((part.sprite.frames[0]?.width ?? 0) * figurePixel(scale)) / scale) * 0.69
                : 0,
            ),
          )
        : Math.max(
            ...foundations.map(
              (box) => Math.abs(axes.c) * (box.x1 - box.x0) + Math.abs(axes.s) * (box.z1 - box.z0),
            ),
          );
  const w = Math.round(width);
  const h = creature ? 2 : lamp ? 3 : 4;
  const drift = lamp ? 3 : creature ? 2 : tree ? 2 : 3;
  const texture = shadows(`${w}:${h}:${drift}`, () =>
    paintTexture(w + h * drift, h, (b) => {
      for (let v = 0; v < h; v++) {
        const inset = v === h - 1 ? 1 : 0;
        b.rect(v * drift + inset, v, w - 2 * inset, 1, "castShadow");
      }
    }),
  );
  const foot = street
    ? lane(item)
    : axes.k * Math.max(0, ...foundations.map((box) => (box.z1 - box.z0) * 0.4));
  return {
    matrix: [1, 0, 0, 1, Math.round(x - width / 2 + 1), Math.round(y + foot)],
    width: texture.width,
    height: h,
    paint: { texture },
    ramp: undefined,
    light: undefined,
    fog: 0,
    haze: 0,
    hit: undefined,
  };
}

function lane(item: Item | undefined): number {
  if (item?.what === "creature") return 5;
  if (item?.what === "road-lamp") return 2;
  return 0;
}

const edge = 1e-4;

function cellDepth(cell: Cell, axes: Axes): number {
  return cell.cx * axes.s + cell.cz * axes.c;
}

function crownOrder(crown: readonly CrownPart[], axes: Axes): CrownPart[] {
  return [...crown].sort((a, b) => depthOf(a, axes) - depthOf(b, axes));
}

interface Placed {
  readonly item: Item;
  readonly tries: readonly Point[];
}

function walkersNow(world: BlockWorld, axes: Axes, now: number): Placed[] {
  return world.walkers.map((walker) => {
    const tick = deliveryTick(walker, now);
    const at = walkerAt(walker, tick);
    const item: Item = {
      what: walker.what,
      x: at.x,
      z: at.z,
      parts: walkerParts(walker, axes, tick).map((part) =>
        "sprite" in part
          ? { sprite: { ...part.sprite, x: part.sprite.x + at.x, z: part.sprite.z + at.z } }
          : part,
      ),
      ...(walker.ramp === undefined ? {} : { ramp: walker.ramp }),
      ...(walker.target === undefined ? {} : { target: walker.target }),
    };
    return { item, tries: beside(at, axes) };
  });
}

function beside(at: Point, axes: Axes): Point[] {
  const stepped = (along: number, across: number): Point => ({
    x: at.x + along * axes.s + across * axes.c,
    z: at.z + along * axes.c - across * axes.s,
  });
  return [stepped(3, 0), stepped(-3, 0), stepped(0, 3), stepped(0, -3)];
}

function byCell(world: BlockWorld, placed: readonly Placed[]): Map<Cell, Item[]> {
  const byAddress = new Map(world.cells.map((cell) => [cellKey(cell), cell]));
  const found = (x: number, z: number): Cell | undefined => byAddress.get(cellKey(cellAt(x, z)));
  const held = new Map<Cell, Item[]>();
  for (const { item, tries } of placed) {
    const cell = tries.map((point) => found(point.x, point.z)).find((each) => each?.land);
    if (cell !== undefined) held.set(cell, [...(held.get(cell) ?? []), item]);
  }
  return held;
}

function raised(units: readonly DrawUnit[], lifts: ReadonlyMap<string, number>): DrawUnit[] {
  return units.map((unit) => {
    const lift = lifts.get(cellKey(unit.cell)) ?? 0;
    if (lift === 0) return unit;
    return {
      ...unit,
      quads: unit.quads.map((quad) => {
        const [a, b, c, d, e, f] = quad.matrix;
        return { ...quad, matrix: [a, b, c, d, e, f + lift] as const };
      }),
    };
  });
}

function pushPart(
  quads: Quad[],
  point: Projector,
  axes: Axes,
  part: Part,
  item: Item,
  fog: number,
  haze: number,
  tick: number,
  scale: number,
  windTick = 0,
  ambient = tick,
): void {
  if ("box" in part) {
    pushBox(quads, point, axes, part.box, fog, haze, part.box.ramp ?? item.ramp, item.target);
    return;
  }
  const sprite = part.sprite;
  const texture =
    sprite.frames[
      frameIndex(
        sprite,
        sprite.wind ? windTick : sprite.ambient ? ambient : item.what === "creature" ? tick : 0,
      )
    ];
  if (texture === undefined) return;
  const [x, y] = point(sprite.x, sprite.y, sprite.z);
  quads.push({
    ...(item.what === "creature" ? { figure: true as const } : {}),
    matrix:
      item.what === "creature"
        ? figureMatrix(x, y, sprite.left, sprite.top, scale)
        : [1, 0, 0, 1, Math.round(x) + sprite.left, Math.round(y) + sprite.top],
    width: texture.width,
    height: texture.height,
    paint: { texture },
    ramp: sprite.ramp ?? item.ramp,
    light: undefined,
    fog,
    haze: 0,
    ...(sprite.halo ? { halo: sprite.halo } : {}),
    ...(sprite.detail ? { detail: sprite.detail } : sprite.wind ? { detail: "flag" as const } : {}),
    hit: spriteHit(item.target, sprite.meaning),
  });
}

function spriteHit(target: Target | undefined, meaning: string | undefined): Hit | undefined {
  if (target === undefined) return undefined;
  return meaning === undefined ? { target } : { target, meaning };
}

function pushBox(
  quads: Quad[],
  point: Projector,
  axes: Axes,
  box: Box,
  fog: number,
  haze: number,
  ramp: RampKey | undefined,
  target: Target | undefined,
): void {
  const { c, s, k } = axes;
  const across = box.x1 - box.x0;
  const tall = box.y1 - box.y0;
  const deep = box.z1 - box.z0;
  const face = (
    key: FaceKey,
    origin: readonly [number, number],
    u: readonly [number, number],
    v: readonly [number, number],
    width: number,
    height: number,
  ): void => {
    const paint = box.faces[key];
    if (paint === undefined || width <= 0 || height <= 0) return;
    const grid = key === "top" ? topGridSeen(axes) : wallGrid;
    const seen = paintSeen(paint, grid);
    const texels = "texture" in seen ? seen.texture : undefined;
    quads.push({
      matrix: [u[0] * grid.x, u[1] * grid.x, v[0] * grid.z, v[1] * grid.z, origin[0], origin[1]],
      width: texels?.width ?? width / grid.x,
      height: texels?.height ?? height / grid.z,
      paint: seen,
      ramp,
      light: key,
      fog,
      haze,
      hit: target === undefined ? undefined : hitOf(target, box, key),
    });
  };
  const down: readonly [number, number] = [0, 1];
  if (c > edge) face("pz", point(box.x0, box.y1, box.z1), [c, s * k], down, across, tall);
  if (c < -edge) face("nz", point(box.x1, box.y1, box.z0), [-c, -s * k], down, across, tall);
  if (s > edge) face("px", point(box.x1, box.y1, box.z1), [s, -c * k], down, deep, tall);
  if (s < -edge) face("nx", point(box.x0, box.y1, box.z0), [-s, c * k], down, deep, tall);
  if (k > edge) face("top", point(box.x0, box.y1, box.z0), [c, s * k], [-s, c * k], across, deep);
}

const wallGrid: Grid = { x: 1, z: 1 };

export function topGridSeen(axes: Axes): Grid {
  return Math.abs(axes.c) >= Math.abs(axes.s) ? frontOnGrid : sideOnGrid;
}

function paintSeen(paint: FacePaint, grid: Grid): QuadPaint {
  if (!("texture" in paint)) return paint;
  const sideOn = grid === sideOnGrid ? paint.sideOn : undefined;
  return { texture: sideOn ?? paint.texture };
}

function hitOf(target: Target, box: Box, key: FaceKey): Hit {
  if (key === "top") return { target };
  const meaning = box.meanings?.[key];
  return meaning === undefined ? { target, side: key } : { target, side: key, meaning };
}
