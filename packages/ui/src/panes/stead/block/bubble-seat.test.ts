import { describe, expect, it } from "vitest";
import { clearOfTheFigurePx, seatClearOf } from "./bubble-seat.ts";

describe("the bubble for a question", () => {
  it("sits clear of its creature and over as little of the town as there is room for", () => {
    const stage = { width: 600, height: 420 };
    const figure = { x: 280, y: 250, width: 40, height: 48 };
    const town = [
      { x: 230, y: 140, width: 160, height: 230 },
      { x: 60, y: 200, width: 120, height: 120 },
    ];
    const seat = seatClearOf(figure, stage, undefined, askSeat, town, 90);
    const bottom = px(seat.style.top) + px(seat.style.height);
    expect(seat["data-clear"]).toBe("above");
    expect(bottom).toBeLessThanOrEqual(town[0]?.y ?? 0);
    expect(bottom - 90).toBeGreaterThanOrEqual(0);

    const crowded = [{ x: 0, y: 0, width: 600, height: 240 }];
    const under = seatClearOf(figure, stage, undefined, askSeat, crowded, 90);
    expect(under["data-clear"]).toBe("below");
    expect(px(under.style.top)).toBeGreaterThanOrEqual(
      figure.y + figure.height + clearOfTheFigurePx,
    );

    const cramped = seatClearOf(figure, { width: 600, height: 300 }, undefined, askSeat, town, 400);
    expect(cramped["data-clear"]).toBe("above");
    expect(px(cramped.style.height)).toBe(figure.y - clearOfTheFigurePx);
  });
});

const askSeat = { widthPx: 240, roomPx: 84 };

function px(value: string | undefined): number {
  return Number.parseFloat(value ?? "");
}
