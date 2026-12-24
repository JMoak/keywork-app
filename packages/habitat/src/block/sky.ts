import { mulberry32 } from "../clock/random.ts";
import type { DrawList, Quad, View } from "./draw-list.ts";
import type { KitColours } from "./kit.ts";
import type { Role } from "./texture.ts";

/**
 * A rect of the sky, on the sky's lattice: its x and y fall on the lattice's lines, and its size is
 * whole lattice cells (`skyPixel` device pixels square).
 *
 * A dithered rect paints every other cell of that lattice, the cells whose column and row add up
 * to an even number, so its checker meets the next rect's and the town's pixels on the same lines.
 * `odd` says the rect's first cell adds up to an odd number and is left out. `checkerPaints` is the
 * rule every painter follows.
 */
export interface Backdrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly role: Role;
  readonly dither: boolean;
  readonly odd?: boolean;
  readonly alpha?: number;
}

/**
 * Whether a dithered rect paints the device pixel at x, y, for sky pixels `s` device pixels
 * square: whole cells of the sky's lattice, counted from the rect's first, every other one.
 */
export function checkerPaints(rect: Backdrop, s: number, x: number, y: number): boolean {
  const cells = Math.floor((x - rect.x) / s) + Math.floor((y - rect.y) / s);
  return ((cells + (rect.odd ? 1 : 0)) & 1) === 0;
}

// The checker's parity for a rect whose first cell is at lattice column `col` and row `line`.
function checker(col: number, line: number): { readonly odd?: true } {
  return ((col + line) & 1) === 1 ? { odd: true } : {};
}

export interface Light {
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
  readonly role: Role;
}

export const starCount = 95;
export const fireflyCount = 10;
export const moonSize = { cap: 18, share: 0.055 } as const;
export const sunSize = { cap: 30, share: 0.043 } as const;
export const lampGlow = { radius: 24, strength: 0.11 } as const;
export const moonCover = 0.25;

export function skyRole(stop: number): Role {
  return `sky.${stop}`;
}

export function backdropOf(colours: KitColours, view: View, list?: DrawList): Backdrop[] {
  const s = skyPixel(view);
  const grid = gridOf(view, list, s);
  const pane = paneOf(view);
  const rects: Backdrop[] = [];
  const stops = colours.sky.length;
  if (colours.night) nightSky(rects, view, stops, s, grid, horizonOf(view, list));
  else daylight(rects, view, stops, s, grid);
  if (colours.star !== undefined) stars(rects, view, s, grid);
  const orb = colours.orb === undefined ? undefined : orbOf(colours, view, pane, s, grid, list);
  if (orb) drawOrb(rects, colours, orb, s, grid);
  clouds(rects, colours.night, view, pane, s, grid, orb);
  if (colours.night && list) lampGlows(rects, list, view, s, grid);
  return rects;
}

/**
 * Everything `backdropOf` reads, as one string: two lists with the same key have the same backdrop,
 * so a window that redraws only what changed can keep its sky. By night the moon finds the
 * skyline of the built faces and lamps glow round their halos; by day neither is read.
 */
export function backdropKey(colours: KitColours, view: View, list?: DrawList): string {
  const parts: (string | number)[] = [JSON.stringify(view)];
  if (list) parts.push(list.pivot.x, list.pivot.y);
  if (colours.night && list)
    for (const quad of list.quads) {
      if (!builtFace(quad) && !quad.halo) continue;
      const paint = quad.paint;
      parts.push(
        quad.matrix.join(","),
        quad.width,
        quad.height,
        quad.halo ?? "",
        "texture" in paint ? paint.texture.key : String(paint.fill),
      );
    }
  return parts.join("|");
}

export function skyPixel(view: View): number {
  return Math.max(1, Math.round(view.scale));
}

interface Grid {
  readonly x: number;
  readonly y: number;
}

interface Pane {
  readonly middle: number;
  readonly room: number;
}

interface Orb {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

// Sky pixels share the town's grid, so a moon or a cloud edge meets a roof on the same lattice.
function gridOf(view: View, list: DrawList | undefined, s: number): Grid {
  if (!list) return { x: 0, y: 0 };
  const phase = (n: number) => ((Math.round(n * view.scale) % s) + s) % s;
  return { x: phase(list.pivot.x), y: phase(list.pivot.y) };
}

function paneOf(view: View): Pane {
  const middle = view.width / 2 + (view.offset?.x ?? 0) * view.scale;
  return { middle, room: 2 * Math.min(middle, view.width - middle) };
}

function horizonOf(view: View, list: DrawList | undefined): number {
  return list ? list.pivot.y * view.scale : view.height * 0.62;
}

// Night air lightens toward the island's ground line and darkens again below it, in steps too
// fine to read as bands.
function nightSky(
  out: Backdrop[],
  view: View,
  stops: number,
  s: number,
  grid: Grid,
  horizon: number,
): void {
  const first = grid.y ? -1 : 0;
  const rows = Math.ceil((view.height - grid.y) / s);
  const line = Math.max(1, Math.round((horizon - grid.y) / s));
  const below = Math.max(1, rows - line);
  const last = stops - 1;
  const at = (row: number) =>
    row <= line ? (last * Math.max(0, row)) / line : last * (1 - (0.45 * (row - line)) / below);
  const steps = 16;
  let start = first;
  let run: number | undefined;
  const flush = (end: number) => {
    if (run === undefined || end <= start) return;
    const stop = Math.floor(run / steps);
    const share = (run % steps) / steps;
    const band = { x: 0, y: start * s + grid.y, width: view.width, height: (end - start) * s };
    out.push({ ...band, role: skyRole(stop), dither: false });
    if (share) out.push({ ...band, role: skyRole(stop + 1), alpha: share, dither: false });
  };
  for (let row = first; row <= rows; row++) {
    const key = Math.round(Math.min(last, at(row)) * steps);
    if (key === run) continue;
    flush(row);
    start = row;
    run = key;
  }
  flush(rows + 1);
}

function stars(out: Backdrop[], view: View, s: number, grid: Grid): void {
  const { width: w, height: h } = view;
  const random = mulberry32(7);
  const size = Math.max(1, s >> 1);
  for (let star = 0; star < starCount; star += 1) {
    const x = Math.floor((random() * w) / s) * s + grid.x;
    const y = Math.floor((random() * h * 0.62) / s) * s + grid.y;
    const bright = star % 12 === 0;
    const length = bright ? Math.max(2, s) : size;
    out.push({
      x,
      y,
      width: length,
      height: length,
      role: bright ? "lampHi" : "star",
      dither: false,
    });
    if (bright && star % 24 === 0) {
      const ray = { role: "star", alpha: 0.4, dither: false } as const;
      out.push({ x: x - length, y, width: 3 * length, height: length, ...ray });
      out.push({ x, y: y - length, width: length, height: 3 * length, ...ray });
    }
  }
}

function orbOf(
  colours: KitColours,
  view: View,
  pane: Pane,
  s: number,
  grid: Grid,
  list: DrawList | undefined,
): Orb {
  const { night } = colours;
  const { cap, share } = night ? moonSize : sunSize;
  const h = view.height;
  const radius = Math.max(3, Math.min(cap, Math.round((Math.min(pane.room, h) * share) / s)));
  const placed = night && list ? behindTheCrown(list, view, pane, s, grid, radius) : undefined;
  if (placed) return placed;
  const x = Math.round((pane.middle + pane.room * (night ? 0.22 : -0.34) - grid.x) / s);
  const y = Math.round(
    (Math.min(h / 2, h / 2 + (view.offset?.y ?? 0) * view.scale) * (night ? 0.36 : 0.24) - grid.y) /
      s,
  );
  return { x, y, radius };
}

// Seat the moon beside the tallest roofline so the crown hides about a quarter of the disc, as
// the target frames do, keeping the disc clear of the caption band and inside the town's pane.
function behindTheCrown(
  list: DrawList,
  view: View,
  pane: Pane,
  s: number,
  grid: Grid,
  r: number,
): Orb | undefined {
  const top = skylineOf(list, view, s, grid);
  const left = Math.ceil((pane.middle - pane.room / 2 - grid.x) / s) + r + 2;
  const right = Math.floor((pane.middle + pane.room / 2 - grid.x) / s) - r - 2;
  if (right <= left) return undefined;
  let peak = Infinity;
  let peakAt = 0;
  for (let col = left - r; col <= right + r; col++) {
    const row = top[col] ?? Infinity;
    if (row < peak) {
      peak = row;
      peakAt = col;
    }
  }
  if (!Number.isFinite(peak)) return undefined;
  const ceiling = Math.ceil((Math.max(view.height * 0.05, 64) - grid.y) / s) + Math.ceil(r * 1.2);
  let area = 0;
  for (let dx = -r; dx < r; dx++) area += 2 * Math.sqrt(Math.max(0, r * r - (dx + 0.5) ** 2));
  const centre = (pane.middle - grid.x) / s;
  let best: Orb | undefined;
  let cost = Infinity;
  for (let x = Math.max(left, peakAt - 3 * r); x <= Math.min(right, peakAt + 3 * r); x++) {
    for (let y = Math.max(ceiling, peak - r); y <= peak + r; y++) {
      let hidden = 0;
      for (let dx = -r; dx < r; dx++) {
        const half = Math.sqrt(Math.max(0, r * r - (dx + 0.5) ** 2));
        const crown = top[x + dx] ?? Infinity;
        hidden += Math.max(0, Math.min(2 * half, y + half - Math.max(crown, y - half)));
      }
      const share = hidden / area;
      if (share > 0.4) continue;
      const away = Math.abs(x - centre) < Math.abs(peakAt - centre) ? 0 : 0.5;
      const score =
        Math.abs(share - moonCover) * 6 +
        Math.abs(x - peakAt) / (4 * r) +
        (y - ceiling) / (6 * r) +
        away;
      if (score < cost) {
        cost = score;
        best = { x, y, radius: r };
      }
    }
  }
  return best;
}

// The highest opaque row of the town's built faces in each sky column; figures, flags, smoke
// and turning sails are left out so the moon does not follow what moves.
function skylineOf(list: DrawList, view: View, s: number, grid: Grid): number[] {
  const top: number[] = [];
  const scale = view.scale;
  const mark = (x0: number, x1: number, y: number) => {
    const row = Math.floor((y - grid.y) / s);
    for (let col = Math.floor((x0 - grid.x) / s); col < Math.ceil((x1 - grid.x) / s); col++) {
      if (!(row >= (top[col] ?? Infinity))) top[col] = row;
    }
  };
  for (const quad of list.quads) {
    if (!builtFace(quad)) continue;
    const [a, , , d, e, f] = quad.matrix;
    const paint = quad.paint;
    if (!("texture" in paint)) {
      mark(e * scale, (e + a * quad.width) * scale, f * scale);
      continue;
    }
    const { width, height, indices } = paint.texture;
    const du = (a * quad.width * scale) / width;
    const dv = (d * quad.height * scale) / height;
    for (let u = 0; u < width; u++) {
      for (let v = 0; v < height; v++) {
        if (!indices[v * width + u]) continue;
        mark(e * scale + u * du, e * scale + (u + 1) * du, f * scale + v * dv);
        break;
      }
    }
  }
  return top;
}

function builtFace(quad: Quad): boolean {
  const [, b, c] = quad.matrix;
  return quad.light !== undefined && !quad.figure && b === 0 && c === 0;
}

function drawOrb(out: Backdrop[], colours: KitColours, orb: Orb, s: number, grid: Grid): void {
  const { x, y, radius } = orb;
  if (!colours.night) {
    if (colours.orbRays) rays(out, x, y, radius, s, grid);
    const reach = radius * (colours.orbRays ? 1.5 : 2.45);
    halo(out, x, y, reach, s, grid, "orb", colours.orbRays ? 0.12 : 0.17);
  }
  for (let d = -radius; d < radius; d += 1) {
    if (colours.orbSlit && d > 1 && d % 4 >= 2) continue;
    const half = Math.round(Math.sqrt(radius * radius - (d + 0.5) * (d + 0.5)));
    out.push(row(x - half, y + d, half * 2, s, grid, "orb"));
  }
  if (colours.night && !colours.orbSlit) moonFace(out, x, y, radius, s, grid);
}

function row(
  col: number,
  line: number,
  length: number,
  s: number,
  grid: Grid,
  role: Role,
): Backdrop {
  return {
    x: col * s + grid.x,
    y: line * s + grid.y,
    width: length * s,
    height: s,
    role,
    dither: false,
  };
}

// The sheet's sun: twelve rays in a ring round the disc, every other twelfth of the turn.
function rays(out: Backdrop[], x: number, y: number, r: number, s: number, grid: Grid): void {
  const inner = r + 3;
  const outer = Math.round(r * 2.5);
  for (let v = -outer; v < outer; v++) {
    let start: number | undefined;
    for (let u = -outer; u <= outer; u++) {
      const d = u * u + v * v;
      const sector = Math.floor((Math.atan2(v + 0.5, u + 0.5) + Math.PI) / (Math.PI / 12));
      const lit = u < outer && d < outer * outer && d > inner * inner && sector % 2 === 0;
      if (lit && start === undefined) start = u;
      else if (!lit && start !== undefined) {
        out.push({ ...row(x + start, y + v, u - start, s, grid, "orb"), alpha: 0.3 });
        start = undefined;
      }
    }
  }
}

// The near side of the moon: each sea one darker shape edged in dust, a few pits, and the limb
// in shade away from the light at the upper left.
function moonFace(out: Backdrop[], ox: number, oy: number, r: number, s: number, grid: Grid) {
  const inside = (u: number, v: number) => (u + 0.5) ** 2 + (v + 0.5) ** 2 < (r - 0.35) ** 2;
  const lit = (u: number, v: number) =>
    (u + 0.5 + r * 0.16) ** 2 + (v + 0.5 + r * 0.16) ** 2 < (r * 1.02) ** 2;
  const seas = r < 8 ? moonSeas.slice(0, 3) : moonSeas;
  const sea = (u: number, v: number, grow: number) =>
    seas.some(
      ([cx, cy, rx, ry]) =>
        ((u + 0.5) / r - cx) ** 2 / (rx + grow) ** 2 +
          ((v + 0.5) / r - cy) ** 2 / (ry + grow) ** 2 <
        1,
    );
  const pits = r < 12 ? [] : moonPits;
  const pit = (u: number, v: number) =>
    pits.some(([cx, cy, size]) => Math.hypot((u + 0.5) / r - cx, (v + 0.5) / r - cy) < size);
  const edge = 1.4 / r;
  for (let v = -r; v < r; v++) {
    let start = -r;
    let role: Role | undefined;
    for (let u = -r; u <= r; u++) {
      const next: Role | undefined =
        u === r || !inside(u, v)
          ? undefined
          : !lit(u, v)
            ? "moonLimb"
            : sea(u, v, 0) || pit(u, v)
              ? "moonStone"
              : sea(u, v, edge)
                ? "moonDust"
                : undefined;
      if (next === role) continue;
      if (role !== undefined) out.push(row(ox + start, oy + v, u - start, s, grid, role));
      start = u;
      role = next;
    }
  }
}

// Seas in units of the radius, after the near side: Imbrium, Serenitatis, Tranquillitatis,
// Procellarum, Nubium and Fecunditatis.
const moonSeas = [
  [-0.26, -0.34, 0.27, 0.2],
  [0.16, -0.33, 0.15, 0.13],
  [0.3, -0.04, 0.19, 0.16],
  [-0.5, 0.08, 0.17, 0.34],
  [-0.12, 0.42, 0.17, 0.1],
  [0.52, 0.24, 0.1, 0.14],
] as const;

const moonPits = [
  [-0.24, 0.1, 0.06],
  [0.02, 0.68, 0.07],
  [0.62, -0.42, 0.05],
] as const;

function halo(
  out: Backdrop[],
  x: number,
  y: number,
  radius: number,
  s: number,
  grid: Grid,
  role: Role,
  strength: number,
): void {
  for (let step = 0; step < 6; step++) {
    const r = Math.round(radius * (1 - step * 0.13));
    const dither = step % 2 === 0;
    for (let v = -r; v < r; v++) {
      const span = Math.round(Math.sqrt(r * r - (v + 0.5) ** 2));
      out.push({
        ...row(x - span, y + v, span * 2, s, grid, role),
        alpha: strength * (0.35 + step * 0.16),
        dither,
        ...(dither ? checker(x - span, y + v) : {}),
      });
    }
  }
}

function lampGlows(out: Backdrop[], list: DrawList, view: View, s: number, grid: Grid): void {
  for (const quad of list.quads) {
    if (!quad.halo) continue;
    const [, , , , x, y] = quad.matrix;
    const cx = Math.round(((x + quad.width / 2) * view.scale - grid.x) / s);
    const cy = Math.round(((y + quad.halo) * view.scale - grid.y) / s);
    halo(out, cx, cy, lampGlow.radius, s, grid, "lamp", lampGlow.strength);
  }
}

type Run = readonly [number, number, Role];

const nightClouds = [
  [0.2, 0.1, 0.16],
  [0.62, 0.05, 0.12],
  [0.9, 0.17, 0.08],
] as const;

const dayClouds = [
  [0.1, 0.26, 0.14],
  [0.4, 0.1, 0.17],
  [0.63, 0.19, 0.2],
] as const;

// Clouds at night are thin bands in two values, the lit top and the body; by day rounded
// billows lit from above, white on top and shaded at the base.
function clouds(
  out: Backdrop[],
  night: boolean,
  view: View,
  pane: Pane,
  s: number,
  grid: Grid,
  orb: Orb | undefined,
): void {
  const left = Math.ceil((pane.middle - pane.room / 2 - grid.x) / s);
  const right = Math.floor((pane.middle + pane.room / 2 - grid.x) / s);
  for (const [cx, cy, span] of night ? nightClouds : dayClouds) {
    const length = Math.max(10, Math.round((pane.room * span) / s));
    const shape = night ? band(length) : billow(length);
    let x = Math.round((pane.middle + (cx - 0.5) * pane.room - grid.x) / s - length / 2);
    const y = Math.round((Math.min(view.height, pane.room) * cy - grid.y) / s);
    if (orb) {
      const reach = Math.ceil(orb.radius * 1.7);
      const clear = y + shape.length < orb.y - reach || y > orb.y + reach;
      if (!clear && x < orb.x + reach && x + length > orb.x - reach)
        x = cx < 0.5 ? Math.min(x, orb.x - reach - length) : Math.max(x, orb.x + reach);
    }
    if (x < left || x + length > right) continue;
    shape.forEach((runs, line) => {
      for (const [start, end, role] of runs)
        out.push(row(x + start, y + line, end - start, s, grid, role));
    });
  }
}

function band(length: number): Run[][] {
  const spans = [
    [0.4, 0.62],
    [0.22, 0.78],
    [0.08, 0.94],
    [0, 1],
    [0.16, 0.86],
  ].map(([a = 0, b = 1]) => [Math.round(a * length), Math.round(b * length)] as const);
  return spans.map(([a, b], line) => {
    const above = spans[line - 1];
    if (!above) return [[a, b, "cloudLit"]];
    const runs: Run[] = [];
    if (above[0] > a) runs.push([a, above[0], "cloudLit"]);
    runs.push([Math.max(a, above[0]), Math.min(b, above[1]), "cloud"]);
    if (b > above[1]) runs.push([above[1], b, "cloudLit"]);
    return runs;
  });
}

// Three round lobes on a flat base, shaded by row: lit where open sky is above, shaded on the
// base row, plain in between.
function billow(length: number): Run[][] {
  const tall = Math.max(4, Math.round(length * 0.36));
  const base = [Math.round(length * 0.14), Math.round(length * 0.87)] as const;
  const filled = (u: number, v: number) =>
    v >= 0 &&
    v < tall &&
    ((v >= Math.round(tall * 0.62) && u >= base[0] && u < base[1]) ||
      billowLobes.some(
        ([cx, cy, size]) =>
          (u + 0.5 - cx * length) ** 2 + (v + 0.5 - cy * tall) ** 2 < (size * tall) ** 2,
      ));
  const rows: Run[][] = [];
  for (let v = 0; v < tall; v++) {
    const runs: Run[] = [];
    let start = 0;
    let role: Role | undefined;
    for (let u = 0; u <= length; u++) {
      const next: Role | undefined =
        u === length || !filled(u, v)
          ? undefined
          : v === tall - 1
            ? "cloudLo"
            : !filled(u, v - 1) || !filled(u, v - 2)
              ? "cloudLit"
              : "cloud";
      if (next === role) continue;
      if (role !== undefined) runs.push([start, u, role]);
      start = u;
      role = next;
    }
    rows.push(runs);
  }
  while (rows.length && !rows[0]?.length) rows.shift();
  return rows;
}

const billowLobes = [
  [0.27, 0.64, 0.36],
  [0.5, 0.5, 0.5],
  [0.73, 0.62, 0.38],
] as const;

// Day air in bands one sky pixel high, on the sky's lattice like everything above the town.
function daylight(out: Backdrop[], view: View, stops: number, s: number, grid: Grid) {
  const { width, height } = view;
  const rows = Math.ceil(height / s);
  const col = grid.x ? -1 : 0;
  const x = col * s + grid.x;
  const across = Math.ceil((width - x) / s) * s;
  for (let row = grid.y ? -1 : 0; row < rows; row++) {
    const at = Math.min(stops - 1, (Math.max(0, row) * (stops - 1)) / (rows * 0.65));
    const stop = Math.floor(at);
    const fraction = at - stop;
    const band = { x, y: row * s + grid.y, width: across, height: s };
    out.push({ ...band, role: skyRole(stop), dither: false });
    if (fraction > 0) {
      const role = skyRole(stop + 1);
      out.push({ ...band, role, alpha: fraction * 0.86, dither: false });
      out.push({ ...band, role, alpha: fraction * 0.34, dither: true, ...checker(col, row) });
    }
  }
}

export function firefliesOf(
  colours: KitColours,
  view: View,
  pivot: number | DrawList,
  _tick: number,
): Light[] {
  if (colours.pool === undefined) return [];
  const pivotY = typeof pivot === "number" ? pivot : pivot.pivot.y;
  const random = mulberry32(11);
  const s = skyPixel(view);
  const across = view.width / s;
  const down = view.height / s;
  const lights = Array.from({ length: fireflyCount }, (_, index) => {
    const bx = (random() - 0.5) * across * 0.6;
    const by = (random() - 0.7) * down * 0.34;
    return {
      x: Math.round(across / 2 + bx + Math.sin(index * 1.9) * 7),
      y: Math.round((pivotY * view.scale) / s + by + Math.cos(index * 2.3) * 5),
      alpha: 0.4 + 0.3 * Math.sin(index * 1.3),
      role: "lampHi",
    };
  });
  if (typeof pivot === "number") return lights;
  const figures = pivot.quads.filter((q) => q.figure && "texture" in q.paint);
  const step = s / view.scale;
  return lights.filter(
    ({ x, y }) =>
      !figures.some(
        ({ matrix: [a, , , d, left, top], width, height }) =>
          (x + 1) * step > left &&
          x * step < left + width * a &&
          (y + 1) * step > top &&
          y * step < top + height * d,
      ),
  );
}
