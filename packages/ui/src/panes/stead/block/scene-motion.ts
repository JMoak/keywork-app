import {
  type ArtOffset,
  type Camera,
  cellPitch,
  type DrawList,
  type Point,
  projectorOf,
  reframed,
  reserved,
  ringFor,
  type Target,
  type BlockWorld as Town,
  type TownChange,
  type View,
} from "@keywork-app/habitat/block";

export function arrivalRing(
  before: Town,
  previous: View | undefined,
  world: Town,
  camera: Camera,
  view: View,
  change: TownChange,
) {
  const [x, y] = projectorOf(world, camera, view)(change.at.x, 0, change.at.z);
  return ringFor(
    change,
    x,
    y,
    view.width / view.scale,
    view.height / view.scale,
    reframed(before, world) || !sameView(previous, view),
  );
}

// A creature's figure giving a small move: its pictures drawn that far from where it stands.
export function withFiguresMoved(
  list: DrawList,
  moved: ReadonlyMap<string, ArtOffset> | undefined,
): DrawList {
  if (moved === undefined || moved.size === 0) return list;
  return {
    ...list,
    quads: list.quads.map((quad) => {
      const target = quad.hit?.target;
      const by = target?.kind === "creature" ? moved.get(target.creature) : undefined;
      if (by === undefined) return quad;
      const [a, b, c, d, e, f] = quad.matrix;
      return { ...quad, matrix: [a, b, c, d, e + by.x, f + by.y] as const };
    }),
  };
}

function sameView(one: View | undefined, other: View): boolean {
  return (
    one !== undefined &&
    one.scale === other.scale &&
    one.slab === other.slab &&
    one.width === other.width &&
    one.height === other.height &&
    one.offset?.x === other.offset?.x &&
    one.offset?.y === other.offset?.y
  );
}

export function whereItHappened(town: Town, holder: string | null): Point | undefined {
  for (const cell of town.cells) {
    for (const item of cell.items) {
      const target = item.target;
      if (holder === null ? target?.kind === "monument" : workshopOf(target, holder)) {
        return { x: item.x, z: item.z };
      }
    }
  }
  return holder === null ? middleOfTheGreen : undefined;
}

const middleOfTheGreen: Point = {
  x: reserved.green.cx * cellPitch,
  z: reserved.green.cz * cellPitch,
};

function workshopOf(target: Target | undefined, slug: string): boolean {
  return target?.kind === "workshop" && target.creature === slug;
}
