import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { cardGapPx, wholeOnStage } from "./card-seat.ts";
import type { Delivery } from "./deliveries.ts";
import { StoreCard, storeCardWidthPx } from "./store-card.tsx";

afterEach(cleanup);

const stage = { width: 600, height: 440, foot: 40 };
const store = { x: 370, y: 190, width: 90, height: 70 };
const changed = [
  ["src/tally.ts"],
  ["src/tally.ts", "packages/ui/src/panes/stead/index.tsx", "README.md", "a.md", "b.md"],
];

describe("the storehouse card", () => {
  it("stays whole on the stage with many deliveries, steps through them by key and names their files", () => {
    for (const wanted of [0, 120, 260, 2000]) {
      const seat = wholeOnStage(store, stage, storeCardWidthPx, wanted);
      const top = Number.parseFloat(seat.top ?? "");
      const tallest = Number.parseFloat(seat["max-height"] ?? "");
      expect(top).toBeGreaterThanOrEqual(cardGapPx);
      expect(top + tallest).toBeLessThanOrEqual(stage.height - stage.foot - cardGapPx);
      expect(tallest).toBeGreaterThanOrEqual(Math.min(wanted, 380));
    }

    const closed: string[] = [];
    const { container } = render(() => (
      <StoreCard
        deliveries={Array.from({ length: 12 }, (_, at) => delivery(at, changed[at] ?? []))}
        older={3}
        store={store}
        stage={stage}
        now={Date.parse("2026-11-26T12:00:00.000Z")}
        nameOf={() => "Wren"}
        whereOf={() => undefined}
        open={() => undefined}
        close={() => closed.push("closed")}
      />
    ));
    const card = container.querySelector(".kw-stead-store") as HTMLElement;
    const shelf = card.querySelector(":scope > .kw-stead-store-shelf") as HTMLElement;
    expect(shelf.querySelectorAll("li")).toHaveLength(12);
    expect(card.style.maxHeight).not.toBe("");
    expect(card.querySelector(":scope > .kw-stead-away-heading")?.textContent).toBe("Delivered");
    expect(card.querySelector(":scope > .kw-stead-away-acts")?.textContent).toBe("done esc");

    expect(document.activeElement?.textContent).toBe("work 0");
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("work 1");
    fireEvent.keyDown(document.activeElement as Element, { key: "End" });
    expect(document.activeElement?.textContent).toBe("work 11");
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(closed).toEqual(["closed"]);

    expect(
      [...shelf.querySelectorAll(".kw-stead-store-files")].map((row) => row.textContent),
    ).toEqual(["src/tally.ts", "src/tally.ts, …/stead/index.tsx and 3 more"]);
  });

  it("opens a file a sealed workshop delivered inside that workshop, since it is not on this computer", () => {
    const opened: [string, string][] = [];
    const { container } = render(() => (
      <StoreCard
        deliveries={[delivery(0, ["home-note.md", "notes/plan.md"]), delivery(1, ["src/tally.ts"])]}
        older={0}
        store={store}
        stage={stage}
        now={Date.parse("2026-11-26T12:00:00.000Z")}
        nameOf={() => "Wren"}
        whereOf={() => undefined}
        open={() => undefined}
        inWorkshop={(shown) => shown.id === "delivery-0"}
        openFile={(shown, file) => void opened.push([shown.id, file])}
        close={() => undefined}
      />
    ));
    const rows = [...container.querySelectorAll(".kw-stead-store-files")];
    const inside = [...(rows[0]?.querySelectorAll("button.kw-stead-store-file") ?? [])];
    expect(inside.map((file) => file.textContent)).toEqual(["home-note.md", "notes/plan.md"]);
    expect(rows[1]?.querySelector("button")).toBeNull();
    expect(rows[1]?.textContent).toBe("src/tally.ts");
    fireEvent.click(inside[1] as HTMLElement);
    expect(opened).toEqual([["delivery-0", "notes/plan.md"]]);
  });
});

function delivery(at: number, files: readonly string[]): Delivery {
  return {
    id: `delivery-${at}`,
    creature: "wren",
    title: `work ${at}`,
    request: null,
    work: "conversation",
    session: "wren-conversation",
    project: null,
    directory: "/home/keeper",
    at: "2026-11-26T09:00:00.000Z",
    opened: false,
    files,
  };
}
