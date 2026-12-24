import type { Axes } from "../../camera.ts";
import type { Pivot, Quad } from "../../draw-list.ts";
import { type Pool, poolAt } from "../../illumination.ts";
import {
  type BlockWorld,
  type Cell,
  cellAt,
  cellKey,
  cellPitch,
  type Footprint,
  halfCell,
  type Tall,
} from "../../model.ts";
import { type Brush, mixedRole, paintTexture, roleAt, textureMemo } from "../../texture.ts";
import { streetLamp } from "./props.ts";
import { sketchRandom } from "./shapes.ts";

const pavingDepth = 8;

type Street = NonNullable<BlockWorld["street"]>;

export function streetLayout(
  cells: readonly Cell[],
  land: Footprint,
  skyline: readonly Tall[],
  style: string,
): Street {
  const centre = (land.x0 + land.x1) / 2;
  const fronts = cells
    .filter((c) =>
      c.items.some((item) =>
        [
          "workshop",
          "house",
          "storehouse",
          "mill",
          "project",
          "well",
          "monument",
          "council",
        ].includes(item.what),
      ),
    )
    .sort((a, b) => a.cx - b.cx || (a.cx < 0 ? b.cz - a.cz : a.cz - b.cz));
  const split =
    fronts.filter((cell) => cell.items.some((item) => item.what === "workshop")).length > 5;
  const rows = split
    ? [fronts.filter((cell) => cell.cz <= 0), fronts.filter((cell) => cell.cz > 0)]
    : [fronts];
  const offsets = new Map<string, number>();
  let width = 0;
  let frontEnd = 0;
  for (const row of rows) {
    let end = 0;
    const positions = new Map<string, number>();
    for (const cell of row) {
      const projects = cell.items.filter((item) => item.what === "project");
      const towers = projects.filter((item) =>
        item.parts.some((part) => "box" in part && part.box.y1 > 40),
      );
      if (projects.length && !towers.length) continue;
      const left = Math.min(...towers.map((t) => t.x));
      const right = Math.max(...towers.map((t) => t.x));
      const centreX = towers.length ? (left + right) / 2 : cell.cx * cellPitch;
      const green = cell.cx === 0 && cell.cz === 1;
      const mill = cell.cx === 1 && cell.cz === -1;
      const span = green
        ? 42
        : mill
          ? 34
          : towers.length
            ? right - left + 36
            : cell.cx === 0
              ? 56
              : 46;
      positions.set(cellKey(cell), end + span / 2 + (green ? 5 : 0) - centreX + centre);
      end += span;
    }
    for (const [key, at] of positions) offsets.set(key, at - end / 2);
    if (row === rows[0]) frontEnd = end;
    width = Math.max(width, end + (row === rows[1] ? 106 : 2 * endMargin));
  }
  const height = (rows[1] ?? []).flatMap((cell) =>
    cell.items.flatMap((item) =>
      item.parts.flatMap((part) => ("box" in part ? [part.box.y1] : [])),
    ),
  );
  const rise = split ? Math.max(68, ...height.map((y) => y + 28)) : 0;
  const half = Math.ceil(
    Math.max(width / 2, (land.z1 - land.z0) / 2 + 12, ...skyline.map((t) => t.fromACorner + 6)),
  );
  // The market is set down past the last front once all else has its place, so a town stands the
  // same with a market as without one.
  const market = cells.find((cell) => cell.items.some((item) => item.what === "market"));
  if (market)
    offsets.set(cellKey(market), (frontEnd + marketSpan) / 2 - market.cx * cellPitch + centre);
  return {
    offsets,
    rise,
    style,
    depth: pavingDepth + 3 * Math.min(22, 7 + Math.ceil(fronts.length * 0.75)),
    width: 2 * half,
    ...(market ? { overhang: Math.max(0, frontEnd / 2 + marketSpan + endMargin - half) } : {}),
  };
}

const endMargin = 18;
const marketSpan = 66;

export function elevation(street: Street, z: number): number {
  return z <= halfCell ? street.rise : 0;
}

export function stagger(street: Street, x: number, z: number, axes: Axes): number {
  if (axes.k !== 0 || !axes.c) return 0;
  const { cx, cz } = cellAt(x, z);
  const offset =
    street.offsets.get(`${cx},${cz}`) ?? street.offsets.get(`${cx},${cz > 0 ? 1 : 0}`) ?? 0;
  if (z !== halfCell) return Math.round(offset * axes.c ** 5);
  const corner = (column: number) =>
    street.offsets.get(`${column},0`) ?? street.offsets.get(`${column - 1},0`) ?? offset;
  const along = (x + halfCell) / cellPitch - cx;
  const shift = corner(cx) * (1 - along) + corner(cx + 1) * along;
  return Math.round(shift * axes.c ** 5);
}

export function streetOf(
  world: BlockWorld,
  pivot: Pivot,
  axes: Axes,
  slab: number,
): Quad | undefined {
  const { bounds, illumination, roots, street } = world;
  if (!street || !illumination || axes.k !== 0) return;
  const middleX = (bounds.minX + bounds.maxX) / 2;
  const middleZ = (bounds.minZ + bounds.maxZ) / 2;
  const { rise } = street;
  const half = street.width / 2;
  const overhang = street.overhang ?? 0;
  const width = street.width + overhang;
  // The street reaches on to where the market stands: past its right end from the front, past its
  // left one from behind, and as far past both from the side.
  const start = half + Math.round((overhang * (1 - axes.c)) / 2);
  const project = (x: number, z: number) =>
    start +
    Math.round((x - middleX) * axes.c - (z - middleZ) * axes.s + stagger(street, x, z, axes));
  const lights = illumination.lamps
    .filter((lamp) => lamp.y < lamp.reach)
    .map((lamp) => ({
      u: project(lamp.x, lamp.z),
      v: lamp.reach > 24 ? 4 : 0,
      level: elevation(street, lamp.z),
      radius: lamp.reach * 0.42,
      strength: lamp.strength * (1 - (lamp.y / lamp.reach) ** 3),
      colour: "lamp",
    }));
  const lamps = world.cells.flatMap((cell) =>
    cell.items.filter((item) => item.what === "road-lamp").map((item) => project(item.x, item.z)),
  );
  const landings = rise ? [42, width - 43] : [];
  if (illumination.night)
    for (const u of landings)
      lights.push({ u, v: 4, level: 0, colour: "lamp", radius: 23, strength: 0.68 });
  const masses = world.cells
    .flatMap((cell) =>
      cell.items.flatMap((item) => {
        const boxes = item.parts.flatMap((part) =>
          "box" in part && part.box.y0 === 0 ? [part.box] : [],
        );
        const weight = Math.max(0, ...boxes.map((box) => (box.x1 - box.x0) * box.y1));
        return weight > 100 ? [{ x: project(item.x, item.z), weight }] : [];
      }),
    )
    .sort((a, b) => b.weight - a.weight);
  const first = masses[0]?.x ?? start;
  const second = masses.find((m) => Math.abs(m.x - first) > width * 0.32)?.x;
  const peaks = second === undefined ? [first] : [first, second];
  const { style, depth } = street;
  const visibleDepth = Math.min(depth, slab);
  const key = JSON.stringify([
    style,
    width,
    rise,
    depth,
    visibleDepth,
    roots,
    peaks,
    illumination.night,
    lamps,
    lights,
  ]);
  const texture = sections(key, () =>
    paintTexture(width, visibleDepth + railHeight + rise, (brush) => {
      const fence = (x: number, y: number, length: number) => railing(brush, x, y, length, style);
      if (rise) terrace(brush, width, rise);
      strata(
        brush,
        railHeight + rise + pavingDepth,
        visibleDepth - pavingDepth,
        roots ?? 0,
        illumination.night,
        peaks,
        lights.filter((l) => l.level === 0),
      );
      for (const level of rise ? [0, rise] : [0]) {
        const top = railHeight + rise - level;
        const sources = lights.filter((light) => light.level === level);
        road(brush, width, top, sources, illumination.night);
      }
      for (const x of landings) {
        fence(x - 8, railHeight + rise + 1, 16);
        landingLamp(brush, x, railHeight + rise + 2, illumination.night, style);
      }
      for (const x of lamps) {
        if (x < 24 || x > width - 24) continue;
        fence(x - 8, railHeight + 1, 16);
      }
      fence(1, railHeight + rise + 2, Math.max(10, Math.min(20, Math.min(...lamps) - 4)));
      fence(
        width - 1,
        railHeight + rise + 2,
        -Math.max(10, Math.min(20, width - Math.max(...lamps) - 4)),
      );
    }),
  );
  return {
    matrix: [1, 0, 0, 1, pivot.x - start, pivot.y - railHeight - rise],
    width,
    height: texture.height,
    paint: { texture },
    ramp: undefined,
    light: undefined,
    haze: 0,
    fog: 0,
    hit: undefined,
  };
}

const railHeight = 9;
const sections = textureMemo(96);
const stones = ["path", "pathLo", "cobbleLo", "slateDk"];
const courses = ["ashlarLight", "ashlar", "ashlarDark"] as const;

export function strata(
  brush: Brush,
  top: number,
  height: number,
  age: number,
  night: boolean,
  peaks: readonly number[] = [brush.width / 2],
  lamps: readonly Pool[] = [],
) {
  const { width } = brush;
  const rand = sketchRandom(53 + width);
  const depth = Array.from({ length: Math.ceil(width / 3) }, (_, i) => {
    const x = 3 * i + 1;
    const edge = Math.min(x, width - 1 - x);
    const slope = Math.max(
      ...peaks.map((peak, j) => (j ? 0.78 : 1) - Math.abs(x - peak) / (width * 0.35)),
    );
    const shelf = 0.14 + 0.29 * Math.sin((Math.PI * x) / width);
    const jag = (rand() - 0.5) * 0.054 + 0.048 * Math.sin(i * 0.67);
    return Math.min(
      height,
      3 *
        Math.max(
          1,
          Math.round(
            Math.min(4 + Math.max(0, edge) * 1.05, height * (Math.max(slope, shelf) + jag)) / 3,
          ),
        ),
    );
  });
  for (let y = 0, row = 0; y < height; row++) {
    const h = row === 0 ? 4 : 4 + Math.floor(rand() * 3);
    const low = Math.floor((4 * y) / height);
    for (let x = -Math.floor(rand() * 5); x < width; ) {
      const w = 5 + Math.floor(rand() * 10);
      const face = courses[Math.floor(rand() * 3)] ?? "ashlar";
      const tint = low ? mixedRole(face, "keel", low * 0.33) : face;
      const rim = mixedRole(tint, "stone", 0.26);
      const chip = 1 + Math.floor(rand() * (w - 2));
      for (let j = 0; j < w; j++) {
        const u = x + j;
        const n = Math.min(h, (depth[Math.floor(u / 3)] ?? 0) - y);
        if (n <= 0) continue;
        const at = top + y;
        brush.rect(u, at, 1, n, "mortar");
        if (!j || n === 1) continue;
        brush.rect(u, at, 1, n - 1, tint);
        if (j < w - 1) brush.dot(u, at, rim);
        if (j === w - 1 && n > 3) brush.rect(u, at + 1, 1, n - 2, "ashlarDark");
        if (n > 3 && j === chip) brush.dot(u, at + 2, rand() < 0.5 ? rim : "mortar");
        if (j === 1 && n > 2) brush.dot(u, at + 1, rim);
        if (!row) {
          if (night) {
            const pool = poolAt(lamps, u, 9, true);
            if (pool) brush.wash(u, at, 1, 2, pool.colour, Math.round(pool.alpha * 5) / 5);
          } else brush.rect(u, at, 1, 1, "sunEdge");
        }
      }
      x += w;
    }
    y += h;
  }
  for (let x = 2; x < width - 3; x += 5 + Math.floor(rand() * 9)) {
    const w = 2 + Math.floor(rand() * 5);
    const overhang = 1 + Math.floor(rand() * 3);
    brush.rect(x, top, w, overhang, "leafLo");
    brush.rect(x + 1, top, w - 2, Math.max(1, overhang - 1), "leaf");
    brush.dot(x + 1, top, "leafHi");
    brush.dot(x + w - 2, top + overhang, "grassLo");
  }
  const count = width <= cellPitch ? 1 : 3;
  const shoots = sketchRandom(61);
  for (let tier = 1; tier <= age; tier++) {
    for (let i = 0; i < count; i++) {
      const x = Math.floor(
        ((i + (tier === 1 ? 0.48 : tier === 2 ? 0.16 : 0.79) + 0.18 * (shoots() - 0.5)) * width) /
          count,
      );
      const length = height * (0.16 + (age - tier + 1) * 0.2 + shoots() * 0.14);
      root(brush, x, top, Math.floor(length));
    }
  }
}

function road(brush: Brush, width: number, top: number, sources: readonly Pool[], night: boolean) {
  brush.mark("road", 0, top, width, pavingDepth);
  const rand = sketchRandom(width);
  for (let y = 0; y < 8; y += 2) {
    for (let x = -Math.floor(rand() * 7); x < width; ) {
      const length = 5 + Math.floor(rand() * 8);
      const stone = stones[Math.floor(rand() * stones.length)] ?? "path";
      brush.rect(x, top + y, length, 2, stone);
      brush.rect(x, top + y, length, 1, mixedRole(stone, "trim", 0.16));
      brush.dot(x, top + y + 1, "pathLo");
      x += length;
    }
  }
  brush.rect(0, top + 7, width, 1, "stone");
  let poolStart = 0;
  let poolDepth = 0;
  for (let x = 0; x < width; x++) {
    const nearby = sources.filter((lamp) => Math.abs(lamp.u - x) < lamp.radius);
    let reach = 0;
    for (let y = 0; nearby.length && y < pavingDepth; y++) {
      const pool = poolAt(nearby, x, y * 2, night);
      if (pool) {
        reach = y + 1;
        brush.wash(x, top + y, 1, 1, pool.colour, pool.alpha);
      }
    }
    if (reach === poolDepth) continue;
    if (poolDepth) brush.mark("pool", poolStart, top, x - poolStart, poolDepth);
    poolStart = x;
    poolDepth = reach;
  }
  if (poolDepth) brush.mark("pool", poolStart, top, width - poolStart, poolDepth);
}

function landingLamp(brush: Brush, x: number, y: number, night: boolean, style: string) {
  const lamp = streetLamp(style, night);
  const art = lamp.frames[0];
  if (!art) return;
  brush.mark("streetLamp", x + lamp.left, y + lamp.top, art.width, art.height);
  if (night) {
    const light = [
      { u: x, v: y + lamp.top + (lamp.halo ?? 6), radius: 16, strength: 0.37, colour: "lamp" },
    ];
    for (let row = y - 39; row < y - 7; row++) {
      for (let column = x - 16; column < x + 16; column++) {
        const pool = poolAt(light, column, row, night);
        if (pool) brush.wash(column, row, 1, 1, pool.colour, pool.alpha);
      }
    }
  }
  for (let row = 0; row < art.height; row++) {
    for (let column = 0; column < art.width; column++) {
      const role = roleAt(art, column, row);
      if (role) brush.dot(x + lamp.left + column, y + lamp.top + row, role);
    }
  }
}

function terrace(brush: Brush, width: number, rise: number) {
  const rand = sketchRandom(width);
  brush.rect(0, railHeight, width, rise, "rockLo");
  for (let y = 8; y < rise; y += 4) {
    for (let x = -(y % 8); x < width; x += 12) {
      const stone = rand() < 0.5 ? "rock" : "soilLo";
      brush.rect(x, railHeight + y, 11, 3, stone);
      brush.rect(x, railHeight + y, 11, 1, mixedRole(stone, "ink", 0.15));
    }
  }
  for (const side of [-1, 1]) {
    for (let y = 8; y < rise; y += 4) {
      const x = 22 + Math.round(18 * (1 - y / rise));
      const left = side === 1 ? x - 11 : width - x - 11;
      brush.rect(left - 1, railHeight + y, 24, 5, "ink");
      brush.rect(left, railHeight + y, 22, 4, "slateDk");
      brush.rect(left, railHeight + y, 22, 2, "stone");
      brush.rect(left, railHeight + y, 22, 1, "trimLo");
      brush.dot(left + 1, railHeight + y, "trim");
      brush.dot(left + 20, railHeight + y, "trim");
    }
  }
}

function root(brush: Brush, x: number, y: number, length: number) {
  brush.mark("roots", x - 3, y, 7, length + 1);
  brush.rect(x - 3, y, 7, 2, "leafLo");
  for (let n = 0; n < length; n++) {
    const lean = Math.round(Math.sin(n * 0.54 + x));
    brush.dot(x + lean, y + n, "leafLo");
    if (n % 3 === 0) {
      const side = n % 2 ? -1 : 1;
      brush.rect(x + lean + side, y + n, 2, 2, "leaf");
      brush.dot(x + lean + side, y + n, "leafHi");
    }
  }
}

function railing(brush: Brush, start: number, y: number, length: number, style: string) {
  const x = Math.min(start, start + length),
    w = Math.abs(length);
  if (style === "lantern") {
    for (let i = 0; i < w; i++) {
      brush.dot(x + i, y - 5 + (i % 5), "wood");
      brush.dot(x + i, y - 1 - (i % 5), "wood");
    }
    for (const top of [y - 7, y - 2]) {
      brush.rect(x, top, w, 2, "woodDk");
      brush.rect(x, top, w, 1, "woodHi");
    }
    for (let i = 0; i <= w; i += 5) brush.rect(x + i, y - 8, 2, 8, "timber");
    return;
  }
  if (style === "neon") {
    brush.rect(x, y - 6, w, 6, "slate");
    brush.rect(x, y - 6, w, 1, "lamp");
    brush.rect(x, y - 2, w, 1, "accent");
    for (let i = 0; i <= w; i += 6) brush.rect(x + i, y - 7, 1, 7, "stone");
    return;
  }
  if (style === "terrace") {
    brush.rect(x, y - 6, w, 6, "stone");
    brush.rect(x, y - 7, w, 1, "woodHi");
    for (let i = 1; i < w - 3; i += 5) {
      brush.erase(x + i, y - 4, 3, 4);
      brush.erase(x + i + 1, y - 5, 1, 1);
      brush.rect(x + i + 3, y - 5, 1, 5, "plasterHi");
    }
    return;
  }
  brush.rect(x, y - 5, w, 6, "ink");
  for (let i = 2; i < w - 1; i += 3) {
    brush.rect(x + i, y - 4, 1, 4, "trimLo");
    brush.dot(x + i, y - 4, "trimHi");
  }
  brush.rect(x, y - 6, w + 1, 1, "trim");
  brush.rect(x, y - 1, w + 1, 1, "stone");
  for (const post of [x, x + w]) {
    brush.rect(post - 1, y - 8, 3, 9, "ink");
    brush.rect(post, y - 7, 1, 7, "trimLo");
    brush.rect(post - 1, y - 7, 3, 1, "trimHi");
  }
}
