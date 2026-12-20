import { mulberry32 } from "../clock/random.ts";
import type { DrawList, View } from "./draw-list.ts";
import type { KitColours } from "./kit.ts";
import type { Role } from "./texture.ts";

export interface Backdrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly role: Role;
  readonly dither: boolean;
  readonly alpha?: number;
}

export interface Light {
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
  readonly role: Role;
}

export const starCount = 95;
export const fireflyCount = 10;

export function skyRole(stop: number): Role {
  return `sky.${stop}`;
}

export function backdropOf(colours: KitColours, view: View, list?: DrawList): Backdrop[] {
  const { width: w, height: h } = view;
  const s = skyPixel(view);
  const rects: Backdrop[] = [];
  const centreX = Math.round(w / 2 / s) * s;
  const centreY = Math.round((h * 0.54) / s) * s;
  const oval = (rx: number, ry: number, role: Role, dither: boolean): void => {
    for (let y = Math.ceil((centreY - ry) / s) * s; y < centreY + ry; y += s) {
      const dy = (y + s / 2 - centreY) / ry;
      if (dy <= -1 || dy >= 1) continue;
      const half = Math.round((rx * Math.sqrt(1 - dy * dy)) / s) * s;
      if (half > 0) rects.push({ x: centreX - half, y, width: half * 2, height: s, role, dither });
    }
  };
  const stops = colours.sky.length;
  if (!colours.night) daylight(rects, view, stops, s);
  else
    for (let stop = 0; stop < stops; stop += 1) {
      const share = 1 - stop / (stops + 0.8);
      const rx = w * 0.44 * share;
      const ry = h * 0.42 * share;
      oval(rx * 1.07, ry * 1.09, skyRole(stop), true);
      oval(rx, ry, skyRole(stop), false);
    }
  if (colours.star !== undefined) {
    const random = mulberry32(7);
    const size = Math.max(1, s >> 1);
    for (let star = 0; star < starCount; star += 1) {
      const x = Math.floor((random() * w) / s) * s;
      const y = Math.floor((random() * h * 0.62) / s) * s;
      const bright = star % 12 === 0;
      const length = bright ? Math.max(2, s) : size;
      rects.push({
        x,
        y,
        width: length,
        height: length,
        role: bright ? "lampHi" : "star",
        dither: false,
      });
      if (bright && star % 24 === 0) {
        rects.push({
          x: x - length,
          y,
          width: 3 * length,
          height: length,
          role: "star",
          alpha: 0.4,
          dither: false,
        });
        rects.push({
          x,
          y: y - length,
          width: length,
          height: 3 * length,
          role: "star",
          alpha: 0.4,
          dither: false,
        });
      }
    }
  }
  if (colours.orb !== undefined) {
    const middle = w / 2 + (view.offset?.x ?? 0) * view.scale;
    const room = Math.min(middle, w - middle) * 2;
    const ox = Math.round((middle + room * (colours.night ? 0.22 : -0.34)) / s);
    const oy = Math.round(
      (Math.min(h / 2, h / 2 + (view.offset?.y ?? 0) * view.scale) *
        (colours.night ? 0.36 : 0.24)) /
        s,
    );
    const radius = Math.max(
      3,
      Math.min(30, Math.round((Math.min(room, h) * (colours.night ? 0.095 : 0.043)) / s)),
    );
    if (colours.night && !colours.orbSlit) {
      halo(rects, ox, oy, radius * 2.4, s, "orb", 0.045);
    } else if (!colours.night) {
      halo(rects, ox, oy, radius * 2.45, s, "orb", 0.17);
    }
    for (let d = -radius; d < radius; d += 1) {
      if (colours.orbSlit && d > 1 && d % 4 >= 2) continue;
      const half = Math.round(Math.sqrt(radius * radius - (d + 0.5) * (d + 0.5)));
      rects.push({
        x: (ox - half) * s,
        y: (oy + d) * s,
        width: half * 2 * s,
        height: s,
        role: "orb",
        dither: false,
      });
    }
    if (colours.night && !colours.orbSlit) craters(rects, ox, oy, radius, s);
  }
  if (colours.night && list) {
    for (const quad of list.quads) {
      if (!quad.halo) continue;
      const [, , , , x, y] = quad.matrix;
      halo(
        rects,
        Math.round(((x + quad.width / 2) * view.scale) / s),
        Math.round(((y + quad.halo) * view.scale) / s),
        10,
        s,
        "lamp",
        0.075,
      );
    }
  }
  return rects;
}

export function skyPixel(view: View): number {
  return Math.max(1, Math.round(view.scale));
}

function halo(
  out: Backdrop[],
  x: number,
  y: number,
  radius: number,
  pixel: number,
  role: Role,
  strength: number,
): void {
  for (let step = 0; step < 6; step++) {
    const r = Math.round(radius * (1 - step * 0.13));
    for (let v = -r; v < r; v++) {
      const span = Math.round(Math.sqrt(r * r - (v + 0.5) ** 2));
      out.push({
        x: (x - span) * pixel,
        y: (y + v) * pixel,
        width: span * 2 * pixel,
        height: pixel,
        role,
        alpha: strength * (0.35 + step * 0.16),
        dither: step % 2 === 0,
      });
    }
  }
}

function daylight(out: Backdrop[], view: View, stops: number, s: number) {
  const { width, height } = view;
  const rows = Math.ceil(height / s);
  for (let row = 0; row < rows; row++) {
    const at = Math.min(stops - 1, (row * (stops - 1)) / (rows * 0.65));
    const stop = Math.floor(at);
    const fraction = at - stop;
    const band = { x: 0, y: row * s, width, height: s };
    out.push({ ...band, role: skyRole(stop), dither: false });
    if (fraction > 0) {
      const role = skyRole(stop + 1);
      out.push({ ...band, role, alpha: fraction * 0.86, dither: false });
      out.push({ ...band, role, alpha: fraction * 0.34, dither: true });
    }
  }
  const middle = width / 2 + (view.offset?.x ?? 0) * view.scale;
  const room = 2 * Math.min(middle, width - middle);
  const rand = mulberry32(327);
  for (const [cx, cy, span] of [
    [0.09, 0.26, 0.13],
    [0.37, 0.096, 0.16],
    [0.59, 0.18, 0.19],
  ] as const) {
    const x = Math.round((middle + (cx - 0.5) * room) / s);
    const y = Math.round((Math.min(height, room) * cy) / s);
    const w = Math.max(10, Math.round((room * span) / s));
    for (let i = 0; i < 10; i++) {
      const dx = Math.round(w * (i / 10 - 0.5));
      const h = Math.round(w * (0.04 + (1 - Math.abs(i - 5) / 5) * (0.06 + rand() * 0.1)));
      const wide = Math.ceil(w * (0.14 + rand() * 0.13));
      for (let j = 0; j <= h; j++)
        out.push({
          x: (x + dx + Math.floor(j / 2)) * s,
          y: (y - j) * s,
          width: Math.max(1, wide - j) * s,
          height: s,
          role: j >= h - 1 || i < 3 ? "paper" : "cloud",
          dither: false,
        });
    }
  }
}

function craters(out: Backdrop[], ox: number, oy: number, r: number, s: number) {
  const rand = mulberry32(830);
  const circles = [
    [-0.49, -0.32, 0.25],
    [-0.16, -0.5, 0.16],
    [0.13, -0.31, 0.23],
    [0.5, -0.55, 0.12],
    [0.43, -0.03, 0.24],
    [-0.32, 0.14, 0.21],
    [-0.49, 0.42, 0.12],
    [0.04, 0.56, 0.18],
    [0.32, 0.44, 0.14],
  ] as const;
  for (const [cx, cy, size] of circles) {
    const reach = Math.max(1, Math.round(r * size));
    for (let y = -reach; y <= reach; y++) {
      const half = Math.round(Math.sqrt(reach * reach - y * y));
      const u = Math.round(cx * r) - half + Math.floor(rand() * 3) - 1;
      const v = Math.round(cy * r) + y;
      const end = Math.round(Math.sqrt((r - 1) ** 2 - v * v));
      const start = Math.max(u, -end);
      const width = Math.min(end - start, 2 * half + 1);
      if (!(width > 0)) continue;
      const row = { y: (oy + v) * s, height: s, dither: false };
      out.push({ ...row, x: (ox + start) * s, width: width * s, role: "moonDust" });
      if (width > 2 && y < reach - 1)
        out.push({ ...row, x: (ox + start + 1) * s, width: (width - 2) * s, role: "moonStone" });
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
