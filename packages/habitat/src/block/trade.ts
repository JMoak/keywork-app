import type { Projector, Quad, View } from "./draw-list.ts";
import type { MarketSpec, StallSpec } from "./kit.ts";
import type { Spot } from "./model.ts";
import { type Brush, type IndexedTexture, mixedRole, paintTexture, type Role } from "./texture.ts";

/** One reply paid for by a plan: a light leaves that stall for the workshop that used it. */
export interface Sale {
  readonly stall: number;
  readonly to: string;
  readonly sent: number;
}

/** A plan's limit started again: an airship brings the stall from `from` jars back to its reading. */
export interface Supply {
  readonly stall: number;
  readonly from: number;
  readonly sent: number;
}

export interface MarketNow extends MarketSpec {
  readonly sales?: readonly Sale[] | undefined;
  readonly supply?: Supply | undefined;
}

export interface Trade {
  readonly sales: readonly {
    readonly from: Spot;
    readonly to: Spot;
    readonly sent: number;
    readonly line: string;
  }[];
  readonly supply?:
    | { readonly sent: number; readonly over: Spot; readonly shelves: readonly Spot[] }
    | undefined;
}

export const saleMs = 2600;
const comingMs = 4200;
const jarEveryMs = 280;
const fallMs = 760;
const lingerMs = 500;
const goingMs = 11_000;
const flightStepMs = 50;

/** The stalls as their shelves stand at `now`: a stall being supplied fills as each light lands. */
export function shelvesAt(market: MarketNow, now: number): readonly StallSpec[] {
  const { supply } = market;
  if (supply === undefined) return market.stalls;
  return market.stalls.map((stall, index) => {
    if (index !== supply.stall || stall.standing !== "open") return stall;
    const landed = Math.floor((now - supply.sent - comingMs - fallMs) / jarEveryMs) + 1;
    const jars = Math.min(stall.jars, supply.from + Math.max(0, landed));
    return { ...stall, jars, standing: jars === 0 ? "out" : "open" };
  });
}

/** When the next light lands on a shelf, for a caller that draws the town again only when due. */
export function nextShelfChange(market: MarketNow | undefined, now: number): number | undefined {
  const supply = market?.supply;
  const stall = supply && market.stalls[supply.stall];
  if (!supply || stall?.standing !== "open") return undefined;
  const first = supply.sent + comingMs + fallMs;
  const step = Math.max(0, Math.floor((now - first) / jarEveryMs) + 1);
  return step < stall.jars - supply.from ? first + step * jarEveryMs : undefined;
}

export function trading(trade: Trade | undefined, now: number): boolean {
  if (trade === undefined) return false;
  const during = (sent: number, lasts: number): boolean => sent <= now && now < sent + lasts;
  return (
    trade.sales.some(({ sent }) => during(sent, saleMs)) ||
    (trade.supply !== undefined && during(trade.supply.sent, supplyMs(trade.supply.shelves.length)))
  );
}

/** When what trade draws next changes: a step on while anything flies, else the next to set off. */
export function nextTradeStep(trade: Trade | undefined, now: number): number | undefined {
  if (trade === undefined) return undefined;
  if (trading(trade, now)) return now + flightStepMs;
  const starts = [...trade.sales, ...(trade.supply ? [trade.supply] : [])]
    .map(({ sent }) => sent)
    .filter((sent) => sent > now);
  return starts.length ? Math.min(...starts) : undefined;
}

export function supplyMs(jars: number): number {
  return unloadedAt(jars) + goingMs;
}

function unloadedAt(jars: number): number {
  return comingMs + Math.max(0, jars - 1) * jarEveryMs + fallMs + lingerMs;
}

export interface TradeQuads {
  readonly behind: Quad[];
  readonly before: Quad[];
}

/**
 * What trade draws at `now`. The lights fly in front of the town. The airship passes behind the
 * roofs of a street seen level, and over a town seen from above.
 */
export function tradeAt(
  trade: Trade,
  now: number,
  point: Projector,
  view: View,
  level: boolean,
): TradeQuads {
  const behind: Quad[] = [];
  const before: Quad[] = [];
  for (const { from, to, sent, line } of trade.sales) {
    const at = (since: number) => arc(point, from, to, eased(since / saleMs), saleLift);
    flight(before, at, now - sent, saleMs, line);
  }
  const { supply } = trade;
  if (supply !== undefined) {
    const since = now - supply.sent;
    if (since >= 0 && since < supplyMs(supply.shelves.length)) {
      const ship = shipAt(supply, since, point, view);
      const texture = ships[Math.floor(since / 90) % ships.length] ?? ships[0];
      (level ? behind : before).push(
        still(texture, ship.x - shipSize.hatch, ship.y - shipSize.height),
      );
      supply.shelves.forEach((shelf, jar) => {
        const [x, y] = point(shelf.x, shelf.y, shelf.z);
        const at = (fallen: number): Place => {
          const share = clamped(fallen / fallMs);
          return { x: ship.x + (x - ship.x) * eased(share), y: ship.y + (y - ship.y) * share ** 2 };
        };
        flight(before, at, since - comingMs - jar * jarEveryMs, fallMs);
      });
    }
  }
  return { behind, before };
}

interface Place {
  readonly x: number;
  readonly y: number;
}

const saleLift = { least: 16, share: 0.16, most: 34 } as const;

function arc(
  point: Projector,
  from: Spot,
  to: Spot,
  share: number,
  lift: { readonly least: number; readonly share: number; readonly most: number },
): Place {
  const [ax, ay] = point(from.x, from.y, from.z);
  const [bx, by] = point(to.x, to.y, to.z);
  const rise = Math.min(lift.most, Math.max(lift.least, Math.hypot(bx - ax, by - ay) * lift.share));
  return { x: ax + (bx - ax) * share, y: ay + (by - ay) * share - rise * 4 * share * (1 - share) };
}

const trailEveryMs = 60;
const ember = mixedRole("lamp", "wood", 0.4);

function flight(
  quads: Quad[],
  at: (since: number) => Place,
  since: number,
  lasts: number,
  line?: string,
): void {
  if (since < 0 || since >= lasts) return;
  for (let mote = motes.length; mote > 0; mote -= 1) {
    const then = since - mote * trailEveryMs;
    const texture = motes[mote - 1];
    if (then > 0 && texture) quads.push(centred(texture, at(then)));
  }
  quads.push({ ...centred(light, at(since)), ...(line ? { caption: { line } } : {}) });
}

function shipAt(
  supply: NonNullable<Trade["supply"]>,
  since: number,
  point: Projector,
  view: View,
): Place {
  const [x, roof] = point(supply.over.x, supply.over.y, supply.over.z);
  const y = Math.max(shipSize.height + 2, roof - 5);
  if (since < comingMs) {
    const left = (1 - since / comingMs) ** 2;
    return { x: x + left * (view.width - x + shipSize.width), y: y - left * 10 };
  }
  const gone = clamped((since - unloadedAt(supply.shelves.length)) / goingMs);
  const away = gone ** 1.6;
  const top = Math.max(shipSize.height + 2, y - 26);
  return {
    x: x - away * (x + shipSize.width),
    y: y + (top - y) * eased(clamped(gone * 2.2)) + Math.round(Math.sin(since / 620) * 0.8),
  };
}

function centred(texture: IndexedTexture, { x, y }: Place): Quad {
  return still(texture, x - (texture.width - 1) / 2, y - (texture.height - 1) / 2);
}

function still(texture: IndexedTexture, x: number, y: number): Quad {
  return {
    matrix: [1, 0, 0, 1, Math.round(x), Math.round(y)],
    width: texture.width,
    height: texture.height,
    paint: { texture },
    ramp: undefined,
    light: undefined,
    haze: 0,
    fog: 0,
    hit: undefined,
  };
}

function clamped(share: number): number {
  return Math.min(1, Math.max(0, share));
}

function eased(share: number): number {
  const s = clamped(share);
  return s * s * (3 - 2 * s);
}

// The light carries its own glow. A halo would light the sky too, and the sky would then be
// painted again on every frame of the flight.
const light = paintTexture(7, 7, (brush) => {
  brush.rect(2, 0, 3, 7, ember);
  brush.rect(0, 2, 7, 3, ember);
  brush.rect(1, 1, 5, 5, ember);
  brush.rect(2, 1, 3, 5, "lamp");
  brush.rect(1, 2, 5, 3, "lamp");
  brush.rect(2, 2, 3, 3, "lampHi");
});

const motes = ([3, 2, 2, 1, 1, 1] as const).map((size, behind) =>
  paintTexture(size, size, (brush) => brush.rect(0, 0, size, size, behind < 2 ? "lamp" : ember)),
);

const shipSize = { width: 58, height: 27, hatch: 27 } as const;

const tailFins = [6, 7, 8, 9, 10, 10, 9] as const;
const hull = { x: 27, y: 10, long: 25.5, tall: 8.5 } as const;

function airship(brush: Brush, turn: number): void {
  const half = (x: number): number =>
    hull.tall * Math.sqrt(Math.max(0, 1 - ((x + 0.5 - hull.x) / hull.long) ** 2));
  tailFins.forEach((reach, step) => {
    const x = 42 + step * 2;
    brush.rect(x, hull.y - reach, 2, reach * 2, "slate");
    brush.rect(x, hull.y - reach, 2, 1, "trimHi");
    brush.rect(x, hull.y + reach - 1, 2, 1, "slateDk");
  });
  for (let x = 0; x < shipSize.width; x += 1) {
    const reach = Math.round(half(x));
    if (reach < 1) continue;
    for (let y = hull.y - reach; y < hull.y + reach; y += 1) {
      brush.dot(x, y, hullRole((y + 0.5 - hull.y) / hull.tall));
    }
    brush.dot(x, hull.y - reach, "trimHi");
    brush.dot(x, hull.y + reach - 1, "slateDk");
  }
  for (const x of [12, 20, 28, 36, 43]) {
    const reach = Math.round(half(x)) - 1;
    brush.rect(x, hull.y - reach, 1, reach * 2, "trimLo");
  }
  brush.rect(3, hull.y, 47, 1, "slateDk");
  for (let x = 6; x < 48; x += 4) brush.dot(x, hull.y, "lamp");
  brush.rect(1, hull.y - 1, 2, 3, "trimHi");
  for (const x of [20, 25, 30, 34]) brush.rect(x, 17, 1, 3, "trimLo");
  brush.rect(18, 20, 19, 4, "slate");
  brush.rect(18, 20, 19, 1, "trimHi");
  for (let x = 20; x < 35; x += 3) brush.rect(x, 21, 2, 2, "lamp");
  brush.rect(19, 24, 17, 1, "trimLo");
  brush.rect(24, 25, 7, 1, "ink");
  brush.rect(25, 26, 5, 1, "lamp");
  brush.rect(37, 21, 3, 2, "trimLo");
  for (let y = hull.y - 6; y < hull.y + 6; y += 4) brush.rect(48, y, 8, 2, "trimLo");
  brush.rect(48, hull.y - 1, 9, 2, "trim");
  if (turn === 0) brush.rect(40, 18, 1, 8, "trim");
  else brush.rect(40, 21, 1, 2, "trimHi");
}

function hullRole(height: number): Role {
  if (height < -0.62) return "trimHi";
  if (height < -0.18) return "trim";
  if (height < 0.24) return "stone";
  return height < 0.66 ? "trimLo" : "slate";
}

const ships = [0, 1].map((turn) =>
  paintTexture(shipSize.width, shipSize.height, (brush) => airship(brush, turn)),
) as [IndexedTexture, IndexedTexture];
