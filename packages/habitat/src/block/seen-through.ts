import type { DrawUnit, Quad } from "./draw-list.ts";
import { covers } from "./hit.ts";
import { opaqueAt, type Role, sealTexture } from "./texture.ts";

export const shownThrough: Role = "coat.b";

export function seenThrough(units: readonly DrawUnit[]): DrawUnit[] {
  let walls: Wall[] | undefined;
  const through: DrawUnit[] = [];
  const drawn = units.map((unit, index) => {
    if (!isCreature(unit)) return unit;
    walls ??= wallsOf(units);
    const later = walls.filter((wall) => wall.drawn > index);
    if (!later.length) return unit;
    const shown: Quad[] = [];
    const quads = unit.quads.map((quad) => visiblePart(quad, later, shown));
    if (shown.length)
      through.push({ cell: unit.cell, item: unit.item, quads: shown, through: true });
    return { ...unit, quads };
  });
  return drawn.concat(through);
}

// A sloping wall can cover part of a source pixel. Resolve the silhouette once,
// before either painter blends the wall's edge.
export function paintOrder(quads: readonly Quad[]): Quad[] {
  const scene: Quad[] = [];
  const figures: Quad[] = [];
  for (const quad of quads) {
    if (!quad.figure) scene.push(quad);
    else figures.push(quad.visible ? { ...quad, paint: { texture: quad.visible } } : quad);
  }
  return scene.concat(figures);
}

interface Wall {
  readonly quad: Quad;
  readonly drawn: number;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function isCreature(unit: DrawUnit): boolean {
  return unit.item?.what === "creature";
}

function wallsOf(units: readonly DrawUnit[]): Wall[] {
  return units.flatMap((unit, drawn) =>
    isCreature(unit) ? [] : unit.quads.map((quad) => ({ quad, drawn, ...boundsOf(quad) })),
  );
}

function visiblePart(figure: Quad, walls: readonly Wall[], shown: Quad[]): Quad {
  if (!("texture" in figure.paint)) return figure;
  const texture = figure.paint.texture;
  const [sx, , , sy, left, top] = figure.matrix;
  const near = walls.filter(
    (wall) =>
      wall.right > left &&
      wall.left < left + sx * texture.width &&
      wall.bottom > top &&
      wall.top < top + sy * texture.height,
  );
  if (near.length === 0) return figure;
  let visible: Uint8Array | undefined;
  for (let v = 0; v < texture.height; v += 1) {
    for (let u = 0; u < texture.width; u += 1) {
      const x = left + u * sx;
      const y = top + v * sy;
      if (!opaqueAt(texture, u, v)) continue;
      const wall = near.findLast(({ quad }) => covers(quad, x + sx / 2, y + sy / 2));
      if (!wall) continue;
      visible ??= texture.indices.slice();
      visible[v * texture.width + u] = 0;
      if (wall.quad.light === undefined || ((u + v) & 1) !== 0) continue;
      shown.push({
        ...figure,
        matrix: [sx, 0, 0, sy, x, y],
        width: 1,
        height: 1,
        paint: { fill: shownThrough },
      });
    }
  }
  return visible
    ? { ...figure, visible: sealTexture(texture.width, texture.height, visible, texture.roles) }
    : figure;
}

function boundsOf(quad: Quad): Pick<Wall, "left" | "top" | "right" | "bottom"> {
  const [a, b, c, d, e, f] = quad.matrix;
  const xs = [0, a * quad.width, c * quad.height, a * quad.width + c * quad.height];
  const ys = [0, b * quad.width, d * quad.height, b * quad.width + d * quad.height];
  return {
    left: e + Math.min(...xs),
    top: f + Math.min(...ys),
    right: e + Math.max(...xs),
    bottom: f + Math.max(...ys),
  };
}
