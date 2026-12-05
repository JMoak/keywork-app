import { describe, expect, it } from "vitest";
import type { ScreenPoint, ScreenRect } from "../port.ts";
import type { Standing } from "./arrange.ts";
import { leastTravel, pathsCross, seatedForLeastTravel, travelOf } from "./least-travel.ts";

const card = { width: 300, height: 200 };

function at(x: number, y: number): ScreenRect {
  return { x, y, ...card };
}

function centre(rect: ScreenRect): ScreenPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

// Four panes stand in a square and are dealt a row beneath it, far seat first:
//
//     a     b             a → 4   b → 3   c → 2   d → 1   as dealt: paths cross
//     c     d
//                         c → 1   a → 2   d → 3   b → 4   for the least travel: none does
//  [1]    [2]    [3]    [4]
const stands = new Map<string, ScreenRect>([
  ["a", at(200, 0)],
  ["b", at(600, 0)],
  ["c", at(200, 300)],
  ["d", at(600, 300)],
]);
const row = [at(100, 700), at(500, 700), at(900, 700), at(1300, 700)] as const;
const asDealt: readonly Standing[] = [
  { id: "a", bounds: row[3] },
  { id: "b", bounds: row[2] },
  { id: "c", bounds: row[1] },
  { id: "d", bounds: row[0] },
];

function journeys(seats: readonly Standing[]): { from: ScreenPoint[]; to: ScreenPoint[] } {
  return {
    from: seats.map((seat) => centre(stands.get(seat.id) ?? seat.bounds)),
    to: seats.map((seat) => centre(seat.bounds)),
  };
}

function everyOrder<Item>(items: readonly Item[]): Item[][] {
  if (items.length < 2) return [[...items]];
  return items.flatMap((item, index) =>
    everyOrder(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest]),
  );
}

describe("handing seats to panes already out", () => {
  it("trades seats of one size until no two paths cross", () => {
    const dealt = journeys(asDealt);
    expect(pathsCross(dealt.from, dealt.to)).toBe(true);
    const seated = seatedForLeastTravel({ seats: asDealt, stands, trades: "freely" });
    const settled = journeys(seated);
    expect(pathsCross(settled.from, settled.to)).toBe(false);
    expect(Object.fromEntries(seated.map((seat) => [seat.id, seat.bounds.x]))).toEqual({
      c: 100,
      a: 500,
      d: 900,
      b: 1300,
    });
  });

  it("travels the least of every way the seats could be handed out", () => {
    const seated = journeys(seatedForLeastTravel({ seats: asDealt, stands, trades: "freely" }));
    const from = asDealt.map((seat) => centre(stands.get(seat.id) ?? seat.bounds));
    const everyTravel = everyOrder(row.map(centre)).map((to) => travelOf(from, to));
    expect(travelOf(seated.from, seated.to)).toBeCloseTo(Math.min(...everyTravel), 6);
    expect(travelOf(seated.from, seated.to)).toBeLessThan(
      travelOf(
        from,
        asDealt.map((seat) => centre(seat.bounds)),
      ),
    );
  });

  it("leaves the lead in its seat, and a pane not yet out where it was dealt", () => {
    const led = seatedForLeastTravel({
      seats: asDealt,
      stands,
      trades: "freely",
      keeps: new Set(["a"]),
    });
    expect(led.find((seat) => seat.id === "a")?.bounds).toEqual(row[3]);
    const arriving = new Map([...stands].filter(([id]) => id !== "d"));
    const mixed = seatedForLeastTravel({ seats: asDealt, stands: arriving, trades: "freely" });
    expect(mixed.find((seat) => seat.id === "d")?.bounds).toEqual(row[0]);
  });

  it("trades only between seats of the same size, and only down a column when told so", () => {
    const wide = { ...row[0], width: 500 };
    const uneven = asDealt.map((seat) => (seat.id === "d" ? { id: "d", bounds: wide } : seat));
    const seated = seatedForLeastTravel({ seats: uneven, stands, trades: "freely" });
    expect(seated.find((seat) => seat.id === "d")?.bounds).toEqual(wide);
    const columns = seatedForLeastTravel({ seats: asDealt, stands, trades: "within-columns" });
    expect(columns).toEqual(asDealt);
  });

  it("keeps a pane where it is when that costs no more", () => {
    const here = [centre(at(0, 0)), centre(at(400, 0))];
    expect(leastTravel(here, here)).toEqual([0, 1]);
  });
});
