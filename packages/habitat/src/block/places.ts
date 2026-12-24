import type { SteadPlace } from "@keywork-app/protocol";
import type { DrawList, Quad } from "./draw-list.ts";
import { type PorchMark, porchMarks } from "./kit.ts";
import { type Target, theCouncil } from "./model.ts";

export interface ArtRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type PlaceRects = ReadonlyMap<string, ArtRect>;

export function placeRectsOf(list: DrawList): PlaceRects {
  const bounds = new Map<string, Bounds>();
  for (const quad of list.quads) {
    const place = quad.hit === undefined ? undefined : placeOfTarget(quad.hit.target);
    if (place === undefined) continue;
    const key = placeKey(place);
    bounds.set(key, widened(bounds.get(key), cornersOf(quad)));
  }
  const rects = new Map(list.beyond);
  for (const [key, held] of bounds) rects.set(key, rectOf(held));
  return rects;
}

export function figureRectsOf(
  list: DrawList,
  span: "all" | "body" = "all",
): ReadonlyMap<string, ArtRect> {
  const bounds = new Map<string, Bounds>();
  for (const quad of list.quads) {
    const target = quad.hit?.target;
    if (target?.kind !== "creature") continue;
    const body = bounds.get(target.creature);
    const full = widened(body, cornersOf(quad));
    bounds.set(
      target.creature,
      span === "body" && body ? { ...full, left: body.left, right: body.right } : full,
    );
  }
  const rects = new Map(list.beyondFigures);
  for (const [creature, held] of bounds) rects.set(creature, rectOf(held));
  return rects;
}

export function markRectsOf(list: DrawList): ReadonlyMap<PorchMark, ArtRect> {
  const bounds = new Map<PorchMark, Bounds>();
  for (const quad of list.quads) {
    const mark = porchMarks.find((each) => each === quad.hit?.meaning);
    if (mark !== undefined) bounds.set(mark, widened(bounds.get(mark), cornersOf(quad)));
  }
  return new Map([...bounds].map(([mark, held]) => [mark, rectOf(held)]));
}

export function rectOfPlace(rects: PlaceRects, place: SteadPlace): ArtRect | undefined {
  const own = rects.get(placeKey(place));
  if (own !== undefined || place.kind !== "project") return own;
  return rects.get(placeKey({ kind: "workshop", creature: place.creature }));
}

export function placeOfTarget(target: Target): SteadPlace | undefined {
  switch (target.kind) {
    case "workshop":
      return { kind: "workshop", creature: target.creature };
    case "shed":
      return { kind: "project", creature: target.creature, directory: target.project };
    case "house":
      return { kind: "porch" };
    case "storehouse":
      return { kind: "store" };
    case "mill":
      return { kind: "mill" };
    case "monument":
      return { kind: "green" };
    case "council":
      return { kind: "project", creature: theCouncil, directory: target.directory };
    case "market":
    case "creature":
      return undefined;
  }
}

export function placeKey(place: SteadPlace): string {
  switch (place.kind) {
    case "workshop":
      return `workshop ${place.creature}`;
    case "project":
      return `project ${place.creature} ${pathKey(place.directory)}`;
    default:
      return place.kind;
  }
}

export function pathKey(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function samePlace(one: SteadPlace | undefined, other: SteadPlace | undefined): boolean {
  return one !== undefined && other !== undefined && placeKey(one) === placeKey(other);
}

interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function cornersOf(quad: Quad): Bounds {
  const [a, b, c, d, e, f] = quad.matrix;
  const xs = [0, a * quad.width, c * quad.height, a * quad.width + c * quad.height].map(
    (x) => x + e,
  );
  const ys = [0, b * quad.width, d * quad.height, b * quad.width + d * quad.height].map(
    (y) => y + f,
  );
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

function widened(held: Bounds | undefined, more: Bounds): Bounds {
  if (held === undefined) return more;
  return {
    left: Math.min(held.left, more.left),
    top: Math.min(held.top, more.top),
    right: Math.max(held.right, more.right),
    bottom: Math.max(held.bottom, more.bottom),
  };
}

function rectOf({ left, top, right, bottom }: Bounds): ArtRect {
  return { x: left, y: top, width: right - left, height: bottom - top };
}
