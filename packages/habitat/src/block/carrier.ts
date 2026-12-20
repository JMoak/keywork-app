import { pathLength, pointAlong } from "./cast.ts";
import type { Projector, Quad } from "./draw-list.ts";
import { figureMatrix } from "./figure-art.ts";
import { crossingMs } from "./handoffs.ts";
import type { BlockWorld, Point, Transfer } from "./model.ts";
import { paintTexture } from "./texture.ts";

export function carriersAt(
  world: BlockWorld,
  now: number,
  point: Projector,
  centre: number | undefined,
  scale: number,
): Quad[] {
  return (world.transfers ?? []).flatMap((trip) => {
    const share = (now - trip.sent) / crossingMs;
    if (!(share >= 0 && share < 1)) return [];
    const path =
      centre !== undefined && world.street
        ? streetPath(trip, world.street, point, centre)
        : trip.path;
    const at = pointAlong(path, pathLength(path) * share);
    const [x, y] = centre !== undefined ? [at.x, at.z] : point(at.x, 0, at.z);
    const step = Math.floor(share * 28) % 2;
    const texture = step ? right : left;
    return [
      {
        figure: true,
        ...(trip.line ? { caption: { line: trip.line } } : {}),
        matrix: figureMatrix(x, y, -texture.width / 2, -texture.height, scale),
        width: texture.width,
        height: texture.height,
        paint: { texture },
        ramp: trip.ramp,
        light: undefined,
        haze: 0,
        fog: 0,
        hit: undefined,
      },
    ];
  });
}

function streetPath(
  trip: Transfer,
  street: NonNullable<BlockWorld["street"]>,
  point: Projector,
  mid: number,
) {
  const place = (p: Point) => {
    const [x, y] = point(p.x, -6, p.z);
    return { x, z: y };
  };
  const from = place(trip.from),
    to = place(trip.to);
  if (from.z === to.z) return [from, to];
  const side = from.x + to.x < 2 * mid ? -1 : 1;
  const stair = (p: Point) => ({
    x: mid + side * (street.width / 2 - (p.z < Math.max(from.z, to.z) ? 38 : 22)),
    z: p.z,
  });
  return [from, stair(from), stair(to), to];
}

const left = carrier(0),
  right = carrier(1);
function carrier(step: number) {
  return paintTexture(22, 20, (b) => {
    b.rect(2, 2, 18, 14, "coat.o");
    b.rect(4, 4, 14, 8, "wood");
    b.rect(4, 4, 14, 1, "woodHi");
    b.rect(10, 3, 2, 9, "coat.w");
    b.rect(0, 10, 22, 4, "coat.o");
    b.rect(1, 11, 20, 2, "coat.b");
    b.rect(2, 11, 7, 1, "coat.l");
    for (const x of [4 + 2 * step, 14 - 2 * step]) {
      b.rect(x, 13, 4, 7, "coat.o");
      b.rect(x + 1, 14, 2, 4, "coat.b");
      b.rect(x + 1, 14, 1, 2, "coat.h");
    }
  });
}
