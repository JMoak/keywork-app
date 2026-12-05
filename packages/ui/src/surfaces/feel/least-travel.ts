import type { ScreenPoint, ScreenRect, SurfaceId } from "../port.ts";
import type { Standing } from "./arrange.ts";

export type Trades = "freely" | "within-columns";

export interface Reseating {
  readonly seats: readonly Standing[];
  readonly stands: ReadonlyMap<SurfaceId, ScreenRect>;
  readonly trades: Trades;
  readonly keeps?: ReadonlySet<SurfaceId> | undefined;
}

// Among seats of one size the panes already out trade places until their travel, centre to
// centre, adds up to the least. Two paths of a least-travel pairing never cross: uncrossing
// them would shorten both.
export function seatedForLeastTravel({ seats, stands, trades, keeps }: Reseating): Standing[] {
  const trading = seats.filter((seat) => stands.has(seat.id) && keeps?.has(seat.id) !== true);
  const dealt = new Map<SurfaceId, ScreenRect>();
  for (const pool of pooled(trading, trades)) {
    const from = pool.map((seat) => centreOf(stands.get(seat.id) ?? seat.bounds));
    const to = pool.map((seat) => centreOf(seat.bounds));
    leastTravel(from, to).forEach((seat, pane) => {
      const traveller = pool[pane];
      const bounds = pool[seat]?.bounds;
      if (traveller !== undefined && bounds !== undefined) dealt.set(traveller.id, bounds);
    });
  }
  return seats.map((seat) => ({ id: seat.id, bounds: dealt.get(seat.id) ?? seat.bounds }));
}

export function leastTravel(from: readonly ScreenPoint[], to: readonly ScreenPoint[]): number[] {
  const count = Math.min(from.length, to.length);
  const costs = from
    .slice(0, count)
    .map((start, pane) =>
      to
        .slice(0, count)
        .map((end, seat) => distance(start, end) + (pane === seat ? 0 : keepsItsOwnOnATie)),
    );
  return cheapestPairing(costs);
}

export function travelOf(from: readonly ScreenPoint[], to: readonly ScreenPoint[]): number {
  return from.reduce((sum, start, at) => sum + distance(start, to[at] ?? start), 0);
}

export function pathsCross(from: readonly ScreenPoint[], to: readonly ScreenPoint[]): boolean {
  return from.some((start, one) =>
    from.some(
      (other, two) => one < two && crosses(start, to[one] ?? start, other, to[two] ?? other),
    ),
  );
}

const keepsItsOwnOnATie = 1e-6;

function pooled(seats: readonly Standing[], trades: Trades): Standing[][] {
  const poolOf = ({ bounds }: Standing): string =>
    trades === "freely"
      ? `${bounds.width}x${bounds.height}`
      : `${bounds.width}x${bounds.height}@${bounds.x}`;
  const pools = new Map<string, Standing[]>();
  for (const seat of seats) pools.set(poolOf(seat), [...(pools.get(poolOf(seat)) ?? []), seat]);
  return [...pools.values()].filter((pool) => pool.length > 1);
}

// The Hungarian method with row and column potentials: for each row, the cheapest column, so
// the whole costs the least. Rows and columns are numbered from one; zero is the sentinel.
function cheapestPairing(costs: readonly (readonly number[])[]): number[] {
  const count = costs.length;
  const rowPotential = new Float64Array(count + 1);
  const columnPotential = new Float64Array(count + 1);
  const rowOfColumn = new Int32Array(count + 1);
  const cameFrom = new Int32Array(count + 1);
  for (let row = 1; row <= count; row += 1) {
    rowOfColumn[0] = row;
    const slack = new Float64Array(count + 1).fill(Number.POSITIVE_INFINITY);
    const reached = new Uint8Array(count + 1);
    let column = 0;
    do {
      reached[column] = 1;
      const pairedRow = rowOfColumn[column] ?? 0;
      let least = Number.POSITIVE_INFINITY;
      let next = 0;
      for (let other = 1; other <= count; other += 1) {
        if (reached[other] === 1) continue;
        const reduced =
          (costs[pairedRow - 1]?.[other - 1] ?? 0) -
          (rowPotential[pairedRow] ?? 0) -
          (columnPotential[other] ?? 0);
        if (reduced < (slack[other] ?? 0)) {
          slack[other] = reduced;
          cameFrom[other] = column;
        }
        if ((slack[other] ?? 0) < least) {
          least = slack[other] ?? 0;
          next = other;
        }
      }
      for (let other = 0; other <= count; other += 1) {
        if (reached[other] === 1) {
          const paired = rowOfColumn[other] ?? 0;
          rowPotential[paired] = (rowPotential[paired] ?? 0) + least;
          columnPotential[other] = (columnPotential[other] ?? 0) - least;
        } else slack[other] = (slack[other] ?? 0) - least;
      }
      column = next;
    } while ((rowOfColumn[column] ?? 0) !== 0);
    do {
      const before = cameFrom[column] ?? 0;
      rowOfColumn[column] = rowOfColumn[before] ?? 0;
      column = before;
    } while (column !== 0);
  }
  const columnOfRow = new Array<number>(count).fill(0);
  for (let column = 1; column <= count; column += 1) {
    const row = rowOfColumn[column] ?? 0;
    if (row > 0) columnOfRow[row - 1] = column - 1;
  }
  return columnOfRow;
}

function crosses(a: ScreenPoint, b: ScreenPoint, c: ScreenPoint, d: ScreenPoint): boolean {
  const side = (p: ScreenPoint, q: ScreenPoint, r: ScreenPoint): number =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function distance(from: ScreenPoint, to: ScreenPoint): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function centreOf(rect: ScreenRect): ScreenPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}
