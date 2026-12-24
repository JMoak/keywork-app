import type { FeedItem, FeedState, SteadPlace } from "@keywork-app/protocol";
import { newestFirst, placeKey } from "../feed/order.ts";

// The town's marks as plain data, shared by the small stead's marks and the native window's
// picture: what is marked, and the pixel art each mark is drawn from.

export interface MarkedWork {
  readonly ofCreature: ReadonlyMap<string, FeedItem>;
  readonly ofPlace: ReadonlyMap<string, { readonly item: FeedItem; readonly place: SteadPlace }>;
}

// What the town marks: for each creature, and for each project's building it works in, its newest
// item still on the feed. An honour is never one: it is the creature's moment, not where its work
// stands, so the mark of its last work stays.
export function markedWorkOf(items: readonly FeedItem[]): MarkedWork {
  const ofCreature = new Map<string, FeedItem>();
  const ofPlace = new Map<string, { readonly item: FeedItem; readonly place: SteadPlace }>();
  for (const item of newestFirst(items)) {
    const { creature, directory } = item;
    if (creature === null || item.state === "earned" || item.putAwayAt !== null) continue;
    if (!ofCreature.has(creature)) ofCreature.set(creature, item);
    if (item.project === null || directory === null) continue;
    const key = placeKey(creature, directory);
    if (!ofPlace.has(key))
      ofPlace.set(key, { item, place: { kind: "project", creature, directory } });
  }
  return { ofCreature, ofPlace };
}

// The pixel marks on a 9 by 9 grid: a ground that keeps them readable over any art, then the
// glyph of each state, filled even-odd, with cut-outs in the ground's colour.
export const markGround = "M3 0h3v1h2v2h1v3H8v2H6v1H3V8H1V6H0V3h1V1h2z";
export const markDisc = "M3 1h3v1h1v1h1v3H7v1H6v1H3V7H2V6H1V3h1V2h1z";

export interface PixelGlyph {
  readonly fill: string;
  // Single grid cells drawn back in the ground's colour.
  readonly cuts?: readonly (readonly [number, number])[];
}

export function pixelGlyphOf(state: FeedState): PixelGlyph {
  switch (state) {
    case "working":
      return {
        fill: markDisc,
        cuts: [
          [2, 4],
          [4, 4],
          [6, 4],
        ],
      };
    case "needs-you":
      return { fill: `${markDisc} M4 2h1v3H4z M4 6h1v1H4z` };
    case "delivered":
      return { fill: `${markDisc} M2 5h1v1H2z M3 6h1v1H3z M4 5h1v1H4z M5 4h1v1H5z M6 3h1v1H6z` };
    case "replied":
      return { fill: "M1 2h7v4H4v1H3v1H2V6H1z M2 3h5v2H2z" };
    case "stopped":
      return { fill: "M2 1h5v1h1v5H7v1H2V7H1V2h1z M2 4h5v1H2z" };
    case "earned":
      return { fill: "M4 1h1v2h3v1H7v1H6v1h1v2H6V7H5V6H4v1H3v1H2V6h1V5H2V4H1V3h3z" };
  }
}

// The pointer an edge mark carries toward what lies past the edge, drawn on a 6 by 10 grid.
export const markToward = "M1 1 5 5 1 9Z";

// The cells of a `width` by `height` grid whose centres a path covers, even-odd. Paths use only
// M, L, H, V and Z and their relative forms.
export function cellsOf(path: string, width: number, height: number): boolean[] {
  const loops = loopsOf(path);
  const cells: boolean[] = [];
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const x = column + 0.5;
      const y = row + 0.5;
      let inside = false;
      for (const loop of loops) {
        for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
          const [xi = 0, yi = 0] = loop[i] ?? [];
          const [xj = 0, yj = 0] = loop[j] ?? [];
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
        }
      }
      cells.push(inside);
    }
  }
  return cells;
}

function loopsOf(path: string): [number, number][][] {
  const tokens = path.match(/[MLHVZmlhvz]|-?\d*\.?\d+/g) ?? [];
  const loops: [number, number][][] = [];
  let loop: [number, number][] = [];
  let command = "M";
  let x = 0;
  let y = 0;
  const number = (at: number) => Number(tokens[at]);
  for (let at = 0; at < tokens.length; ) {
    const token = tokens[at] ?? "";
    if (/[A-Za-z]/.test(token)) {
      command = token;
      at++;
      if (command === "Z" || command === "z") {
        if (loop.length) loops.push(loop);
        loop = [];
        command = "M";
      }
      continue;
    }
    const relative = command === command.toLowerCase();
    switch (command.toUpperCase()) {
      case "M":
      case "L":
        if (command.toUpperCase() === "M" && loop.length) {
          loops.push(loop);
          loop = [];
        }
        x = number(at) + (relative ? x : 0);
        y = number(at + 1) + (relative ? y : 0);
        at += 2;
        loop.push([x, y]);
        command = relative ? "l" : "L";
        break;
      case "H":
        x = number(at) + (relative ? x : 0);
        at++;
        loop.push([x, y]);
        break;
      case "V":
        y = number(at) + (relative ? y : 0);
        at++;
        loop.push([x, y]);
        break;
      default:
        at++;
    }
  }
  if (loop.length) loops.push(loop);
  return loops;
}
