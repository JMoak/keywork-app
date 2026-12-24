import type { Pivot, Projector, View } from "./draw-list.ts";
import { figurePixel } from "./figure-art.ts";
import { critterOf } from "./figures.ts";
import {
  along,
  type BlockWorld,
  type Cell,
  cellCenter,
  cellKey,
  type Item,
  plaque,
  type Standing,
} from "./model.ts";

interface Figure {
  item: Item;
  order: number;
  home: boolean;
  left: number;
  seat: number;
  width: number;
  centre: number;
  rise: number;
}

export function streetProjectors(
  world: BlockWorld,
  moving: ReadonlyMap<Cell, Item[]>,
  standing: Standing,
  point: Projector,
  pivot: Pivot,
  view: View,
  streetWidth: number | undefined,
): Map<Item, Projector> {
  const placed = new Map<Item, Projector>();
  if (streetWidth === undefined || !moving.size) return placed;
  if (world.cast.length + world.walkers.length < 2 && !world.cast[0]?.home.lamp) return placed;
  const plots = new Map<string, number>();
  for (const member of world.cast) {
    if (standing.get(member.slug)?.stride !== undefined) continue;
    const plot = cellKey(member.stands.cell);
    plots.set(plot, (plots.get(plot) ?? 0) + 1);
  }
  const { scale } = view;
  const width = Math.round(streetWidth * scale);
  const start = Math.round(pivot.x * scale - width / 2);
  const gap = Math.ceil(2 * scale);
  const cast = new Map(world.cast.map((member) => [member.slug, member]));
  const walkers = new Map(
    world.walkers.flatMap((walker) =>
      walker.target?.kind === "creature"
        ? [[walker.target.creature, critterOf(walker.parts)?.order] as const]
        : [],
    ),
  );
  const rows = new Map<number, Figure[]>();
  for (const items of moving.values())
    for (const item of items) {
      if (item.target?.kind !== "creature") continue;
      const slug = item.target.creature;
      if (standing.get(slug)?.loose) continue;
      const member = standing.get(slug)?.stride === undefined ? cast.get(slug) : undefined;
      const home =
        !!member && !member.seat && cellKey(member.home.cell) === cellKey(member.stands.cell);
      const [x, y] = point(item.x, 0, item.z);
      const span = footprint(item, figurePixel(scale));
      const left = Math.round(x * scale) + span.left - start;
      let seat = left;
      if (home && member.home.lamp) {
        const { ground, door } = member.home;
        const from = along(ground, door, 0, 0);
        const lamp = along(ground, door, plaque, 0);
        const [edge] = point(from.x, 0, from.z);
        const [at] = point(lamp.x, 0, lamp.z);
        if (at > edge) seat = Math.min(left, Math.floor(at * scale) - start - span.width - 1);
      }
      const plot = member?.stands.cell;
      const together = plot && !home && (plots.get(cellKey(plot)) ?? 0) > 1;
      const place = together ? cellCenter(plot.cx, plot.cz) : item;
      const [destination, landing] = point(place.x, 0, place.z);
      const level = landing;
      const figure = {
        item,
        order: member?.order ?? cast.get(slug)?.order ?? walkers.get(slug) ?? 0,
        home,
        left,
        seat,
        width: span.width,
        rise: level - y,
        centre: place === item ? left + span.width / 2 : destination * scale - start,
      };
      const row = rows.get(level) ?? [];
      row.push(figure);
      rows.set(level, row);
    }
  if (streetWidth && world.street?.rise) shareTiers(rows, width, gap, pivot.y, world.street.rise);
  for (const row of rows.values()) {
    row.sort((a, b) => a.centre - b.centre || a.order - b.order);
    const seats =
      arrange(row, width, Math.ceil(6 * scale), true) ??
      arrange(row, width, gap, true) ??
      arrange(row, width, gap, false);
    for (const figure of row) {
      const dx = (seats?.get(figure) ?? figure.left) - figure.left;
      if (!dx && !figure.rise) continue;
      placed.set(figure.item, (x, y, z) => {
        const [u, v] = point(x, y, z);
        return [u + dx / scale, v + figure.rise];
      });
    }
  }
  return placed;
}

function shareTiers(
  rows: Map<number, Figure[]>,
  width: number,
  gap: number,
  front: number,
  rise: number,
) {
  const length = (row: Figure[]) => row.reduce((total, figure) => total + figure.width + gap, -gap);
  for (const level of [front - rise, front]) {
    const row = rows.get(level);
    if (!row || length(row) <= width) continue;
    const other = level === front ? front - rise : front;
    const across = rows.get(other) ?? [];
    row.sort((a, b) => a.order - b.order);
    while (length(row) > width) {
      const guest = row.findLast((figure) => !figure.home);
      if (!guest || length(across) + guest.width + gap > width) break;
      row.splice(row.indexOf(guest), 1);
      guest.rise += other - level;
      across.push(guest);
    }
    rows.set(other, across);
  }
}

function footprint(item: Item, pixel: number) {
  let left = 0,
    right = 0;
  for (const part of item.parts) {
    if (!("sprite" in part)) continue;
    const sprite = part.sprite;
    const x = Math.round(sprite.left * pixel);
    left = Math.min(left, x);
    right = Math.max(right, x + (sprite.frames[0]?.width ?? 0) * pixel);
  }
  return { left, width: right - left };
}

function arrange(row: Figure[], width: number, gap: number, keepDoors: boolean) {
  const seats = new Map<Figure, number>();
  const free = new Int32Array(width + 1).fill(1);
  free[width] = 0;
  const guests: Figure[] = [];
  for (const figure of row) {
    const { seat: left, width: span } = figure;
    if (
      !keepDoors ||
      !figure.home ||
      left < 0 ||
      left + span > width ||
      free.subarray(left, left + span).includes(0)
    ) {
      guests.push(figure);
      continue;
    }
    seats.set(figure, left);
    free.fill(0, Math.max(0, left - gap), Math.min(width, left + span + gap));
  }
  if (!guests.length) return seats;
  for (let x = width - 1; x >= 0; x--) if (free[x]) free[x] = 1 + (free[x + 1] ?? 0);

  let costByEnd = new Float64Array(width + 1);
  const choices = new Map<Figure, Int32Array>();
  for (const figure of guests) {
    const next = new Float64Array(width + 1).fill(Infinity);
    const chosen = new Int32Array(width + 1);
    let best = Infinity,
      seat = 0;
    for (let end = figure.width; end <= width; end++) {
      const left = end - figure.width;
      if ((free[left] ?? 0) >= figure.width) {
        const distance = left + figure.width / 2 - figure.centre;
        const total = (costByEnd[Math.max(0, left - gap)] ?? Infinity) + distance * distance;
        if (total < best) {
          best = total;
          seat = left;
        }
      }
      next[end] = best;
      chosen[end] = seat;
    }
    if (!Number.isFinite(best)) return;
    costByEnd = next;
    choices.set(figure, chosen);
  }
  let end = width;
  for (const figure of guests.reverse()) {
    const left = choices.get(figure)?.[end] ?? 0;
    seats.set(figure, left);
    end = Math.max(0, left - gap);
  }
  return seats;
}
