import { anchored, placed, spriteOf } from "../kits/sketch/shapes.ts";
import { elevation, stagger, strata } from "../kits/sketch/street.ts";
import { type BlockWorld, type Cell, cellKey, cellPitch, movedPart, type Part } from "../model.ts";
import { paintTexture } from "../texture.ts";
import type { Land } from "./lands.ts";
import type { MapSceneInput } from "./scene.ts";

export interface FrontMap {
  readonly local: Land | undefined;
  readonly home: BlockWorld;
  readonly width: number;
  readonly above: number;
  readonly below: number;
  readonly islands: readonly Island[];
}

interface Island {
  readonly land: Land;
  readonly cell: Cell;
  readonly x: number;
  readonly y: number;
  readonly parts: readonly Part[];
}

const platform = 88;
const crossing = 68;
const pitch = platform + crossing;
const gap = 114;

export function frontMapOf(
  input: MapSceneInput,
  away: readonly Cell[],
  owners: ReadonlyMap<string, string>,
): FrontMap {
  const { kit, appearance, town, lands } = input;
  const night = appearance === "night";
  const homeHalf = town.street ? town.street.width / 2 : (town.bounds.maxX - town.bounds.minX) / 2;
  const peers = lands.filter((land) => land.kind !== "home" && land.place !== undefined);
  const columns = Math.max(1, Math.ceil(Math.sqrt(peers.length / 4)));
  const islands = peers.flatMap((land, index) => {
    const cell = away.find((c) => c.land && owners.get(cellKey(c)) === land.id);
    if (!cell) return [];
    const side = index % 2 ? -1 : 1;
    const n = Math.floor(index / 2);
    const count = Math.ceil((peers.length - (index % 2)) / 2);
    const column = Math.floor(n % columns);
    const rows = Math.ceil(count / columns);
    const x = side * (homeHalf + crossing + platform / 2 + column * pitch);
    const y = rows === 1 ? -4 : Math.round((Math.floor(n / columns) - (rows - 1) / 2) * gap - 39);
    const landing = column === 0 ? landingOn(town, homeHalf, side, y) : { y, extension: 0 };
    const parts: Part[] = [
      bridge(
        side,
        landing.y - y,
        landing.extension,
        night && land.online && land.lane.kind !== "offline",
      ),
      base(land, night),
    ];
    const building = land.lends
      ? kit.mill({ turning: land.online && land.loaded ? "drift" : "still", busy: false })
      : land.kind === "hall"
        ? kit.map.hall({ lit: land.online && land.answers, night, flanked: true })
        : kit.map.signpost({ name: "", night });
    parts.push(...building.parts, ...(building.crown ?? []).map((c) => c.part));
    for (const sign of [-1, 1]) {
      const lamp = kit.prop({ kind: "road-lamp", lit: night && land.online });
      const planter = kit.prop({ kind: "flowers" });
      parts.push(
        ...lamp.parts.map((p) => movedPart(p, sign * 38, 0)),
        ...planter.parts.map((p) => movedPart(p, sign * 28, 0)),
      );
    }
    return [{ land, cell, x, y, parts }];
  });
  const homeAbove = town.bounds.height + (town.street?.rise ?? 0);
  return {
    local: lands.find((land) => land.kind === "home"),
    home: town,
    islands,
    width: 2 * Math.max(homeHalf, ...islands.map((i) => Math.abs(i.x) + platform / 2)) + 16,
    above: Math.max(homeAbove, ...islands.map((i) => 66 - i.y)) + 8,
    below: Math.max(town.street?.depth ?? town.bounds.slab, ...islands.map((i) => i.y + 42)) + 8,
  };
}

export function machinePoint(map: FrontMap, x: number, z: number) {
  return map.islands.find((i) => i.cell.cx * cellPitch === x && i.cell.cz * cellPitch === z);
}

function landingOn(town: BlockWorld, half: number, side: number, y: number) {
  const { street, bounds } = town;
  if (!street || y >= -20) return { y: 0, extension: 0 };
  const middle = (bounds.minX + bounds.maxX) / 2;
  const axes = { c: 1, s: 0, k: 0 };
  const walls = town.cells
    .flatMap((c) =>
      c.items.flatMap((item) => {
        const x = (item.x - middle + stagger(street, item.x, item.z, axes)) * side;
        if (x <= 0) return [];
        const top =
          elevation(street, item.z) +
          Math.max(0, ...item.parts.flatMap((p) => ("box" in p ? [p.box.y1] : [])));
        return top > 20 ? [{ x, top }] : [];
      }),
    )
    .sort((a, b) => b.x - a.x);
  const landing = walls.find((w) => w.top >= -y + 4) ?? walls[0];
  if (!landing) return { y: 0, extension: 0 };
  return { y: Math.max(y, 8 - landing.top), extension: Math.ceil(half - landing.x) };
}

function base(land: Land, night: boolean): Part {
  const lit = land.online && night;
  const texture = paintTexture(platform, 42, (b) => {
    strata(b, 5, 36, 0, night);
    const put = (x: number, y: number, w: number, h: number, role: string) =>
      b.rect(x + platform / 2, y, w, h, role);
    put(-platform / 2, 0, platform, 5, "path");
    put(-platform / 2, 4, platform, 1, "trim");
    for (let x = -42; x < 44; x += 6) put(x, 2, 4, 1, "pathLo");
    if (lit)
      for (const x of [-38, 38]) {
        put(x - 5, 1, 11, 1, "lamp");
        put(x - 2, 2, 5, 1, "lampHi");
      }
  });
  return placed(spriteOf([{ texture, left: -platform / 2, top: 0 }]), 0, 0, 0);
}

function bridge(side: number, dy: number, extension: number, lit: boolean): Part {
  const w = crossing + 4 + extension;
  const h = Math.abs(dy) + 28;
  const left = side > 0 ? -platform / 2 - crossing - 2 - extension : platform / 2 - 2;
  const top = Math.min(0, dy) - 15;
  const art = anchored(`crossing|${side}|${dy}|${extension}|${lit}`, left, top, w, h, (put) => {
    for (let i = 0; i < w; i++) {
      const x = left + (side > 0 ? w - 1 - i : i);
      const y = Math.round(dy * Math.min(1, Math.max(0, (i - 15) / (w - 22)))) + 2;
      const arch = Math.round(8 * (Math.abs((i % 24) - 12) / 12) ** 4);
      put(x, y - 1, 1, 6 + arch, "ink");
      put(x, y, 1, 3 + arch, "trimLo");
      put(x, y, 1, 1, "trimHi");
      put(x, y + 3 + arch, 1, 1, "stone");
      put(x, y - 6, 1, 1, "trim");
      if (i % 3 === 0) put(x, y - 5, 1, 4, "trimLo");
      if (i % 32 === 10) {
        put(x - 1, y - 9, 3, 9, "ink");
        put(x, y - 8, 1, 7, "trim");
        put(x - 2, y - 13, 5, 5, "ink");
        put(x - 1, y - 12, 3, 3, lit ? "lamp" : "glass");
        put(x, y - 12, 1, 3, lit ? "paper" : "glint");
        put(x - 2, y - 13, 5, 1, "trim");
      }
    }
  });
  return placed(spriteOf([art]), 0, 0, 0);
}
