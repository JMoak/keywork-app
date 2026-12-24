import type { DrawList, Hit, Quad } from "./draw-list.ts";
import { opaqueAt } from "./texture.ts";

export function hitAt(list: DrawList, x: number, y: number): Hit | undefined {
  return quadAt(list, x, y)?.hit;
}

export function lineAt(list: DrawList, x: number, y: number): string | undefined {
  return pointAt(list, x, y)?.line;
}

export function pointAt(list: DrawList, x: number, y: number) {
  const quad = quadAt(list, x, y);
  if (!quad) return;
  if (!quad.caption?.areas) return { hit: quad.hit, line: quad.caption?.line };
  const texel = texelAt(quad, x, y);
  const area =
    texel &&
    quad.caption.areas?.findLast(
      ({ x, y, width, height }) =>
        texel.u >= x && texel.u < x + width && texel.v >= y && texel.v < y + height,
    );
  return { hit: quad.hit, line: area?.line ?? quad.caption.line };
}

export function pointFor(
  list: DrawList,
  kind: "creature" | "window" | "bell" | "mill" | "lamp",
  slug?: string,
) {
  const { width, height, scale } = list.view;
  for (const quad of list.quads) {
    const target = quad.hit?.target;
    if (slug && (!target || !("creature" in target) || target.creature !== slug)) continue;
    const whole = kind === "bell" ? quad.hit?.meaning === "bell" : target?.kind === kind;
    if (!whole && !quad.caption?.areas) continue;
    const areas = whole
      ? [{ x: 0, y: 0, width: quad.width, height: quad.height }]
      : "texture" in quad.paint
        ? quad.paint.texture.marks?.filter((area) => area.detail === kind)
        : undefined;
    const [a, b, c, d, e, f] = quad.matrix;
    for (const area of areas ?? []) {
      const own = quad.caption?.areas?.find(
        (named) =>
          named.x === area.x &&
          named.y === area.y &&
          named.width === area.width &&
          named.height === area.height,
      )?.line;
      for (let row = 0; row < area.height; row++) {
        for (let col = 0; col < area.width; col++) {
          const u = area.x + ((col + Math.floor(area.width / 2)) % area.width) + 0.5;
          const v = area.y + ((row + Math.floor(area.height / 2)) % area.height) + 0.5;
          const x = a * u + c * v + e;
          const y = b * u + d * v + f;
          if (x < 0 || y < 0 || x * scale >= width || y * scale >= height) continue;
          if (!covers(quad, x, y) || quadAt(list, x, y) !== quad) continue;
          const line = lineAt(list, x, y);
          if (line && (whole || line === own)) return { x, y, line };
        }
      }
    }
  }
  return undefined;
}

function quadAt(list: DrawList, x: number, y: number): Quad | undefined {
  let scenery: Quad | undefined;
  for (let index = list.quads.length - 1; index >= 0; index--) {
    const quad = list.quads[index];
    if (!quad || (scenery && !quad.figure) || !covers(quad, x, y)) continue;
    if (quad.figure) return quad;
    scenery = quad;
  }
  return scenery;
}

export function covers(quad: Quad, x: number, y: number): boolean {
  const texel = texelAt(quad, x, y);
  if (texel === undefined) return false;
  if (quad.visible) return opaqueAt(quad.visible, texel.u, texel.v);
  return "texture" in quad.paint ? opaqueAt(quad.paint.texture, texel.u, texel.v) : true;
}

export function texelAt(
  quad: Quad,
  x: number,
  y: number,
): { readonly u: number; readonly v: number } | undefined {
  const [a, b, c, d, e, f] = quad.matrix;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-9) return undefined;
  const dx = x - e;
  const dy = y - f;
  const u = (d * dx - c * dy) / determinant;
  const v = (a * dy - b * dx) / determinant;
  return u >= 0 && v >= 0 && u < quad.width && v < quad.height ? { u, v } : undefined;
}
