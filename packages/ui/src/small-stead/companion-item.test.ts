import { describe, expect, it } from "vitest";
import { feedItem, inState } from "../feed/testing.ts";
import { companionItemAmong, moreNeedingHim } from "./companion-item.ts";

const needs = (id: string, at: number, creature: string | null = "moss") =>
  inState(feedItem(id, at, { creature }), "needs-you", at);

describe("how many more need him than the one the bubble shows", () => {
  it("counts the others that need him, and only items about a creature that are not put away", () => {
    const items = [
      needs("gate", 3),
      needs("ledger", 7, "pip"),
      needs("roof", 5, "wren"),
      needs("upkeep", 8, null),
      { ...needs("old", 2), putAwayAt: "2026-12-05T10:04:00.000Z" },
      feedItem("working", 9),
    ];
    const shown = companionItemAmong(items, undefined);
    expect(shown?.id).toBe("ledger");
    expect(moreNeedingHim(items, shown)).toBe(2);
  });

  it("is nothing when one or none needs him, or while a passing line shows", () => {
    const one = [needs("gate", 3), feedItem("working", 9)];
    expect(moreNeedingHim(one, companionItemAmong(one, undefined))).toBe(0);
    expect(moreNeedingHim([], undefined)).toBe(0);
    const passing = feedItem("working", 9);
    expect(moreNeedingHim([passing, needs("gate", 3)], passing)).toBe(0);
  });
});

describe("the item his bubble keeps while he is with the companion", () => {
  it("is the one it shows him, until that one is answered or has left the feed", () => {
    const gate = needs("gate", 3);
    const ledger = needs("ledger", 7, "pip");
    const asked = { id: "gate", needsYou: true };
    expect(companionItemAmong([gate, ledger], undefined)?.id).toBe("ledger");
    expect(companionItemAmong([gate, ledger], undefined, asked)?.id).toBe("gate");
    const answered = inState(gate, "replied", 9);
    expect(companionItemAmong([answered, ledger], answered, asked)?.id).toBe("ledger");
    expect(companionItemAmong([ledger], undefined, asked)?.id).toBe("ledger");
  });

  it("keeps a passing line too, which was never his to answer", () => {
    const working = feedItem("working", 5);
    const passing = { id: "working", needsYou: false };
    expect(companionItemAmong([working, needs("gate", 8)], working, passing)?.id).toBe("working");
    expect(companionItemAmong([needs("gate", 8)], working, passing)?.id).toBe("gate");
  });
});
