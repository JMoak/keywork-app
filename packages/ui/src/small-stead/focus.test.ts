import { describe, expect, it } from "vitest";
import { feedItem, inState } from "../feed/testing.ts";
import { focusOf } from "./focus.ts";

const inTheTown = {
  hasBuilding: (_creature: string, directory: string) => directory === "/work/app",
};

describe("what the view of the town in the panel centres on", () => {
  const working = inState(
    feedItem("a", 1, { creature: "moss", directory: "/elsewhere" }),
    "working",
    1,
  );
  const delivered = inState(
    feedItem("b", 2, { creature: "wren", directory: "/elsewhere" }),
    "delivered",
    5,
  );
  const asked = inState(
    feedItem("c", 3, { creature: "pip", directory: "/elsewhere" }),
    "needs-you",
    3,
  );
  const askedLater = inState(
    feedItem("d", 4, { creature: "tam", directory: "/elsewhere" }),
    "needs-you",
    4,
  );

  it("is the creature whose item needs him, the newest need first, before anything that changed later", () => {
    expect(focusOf({ items: [working, delivered, asked], chosen: "moss", ...inTheTown })).toEqual({
      kind: "creature",
      creature: "pip",
    });
    expect(
      focusOf({ items: [asked, askedLater, delivered], chosen: undefined, ...inTheTown }),
    ).toEqual({ kind: "creature", creature: "tam" });
  });

  it("is otherwise the one whose item changed last, and with no items the creature he last chose", () => {
    expect(focusOf({ items: [working, delivered], chosen: "moss", ...inTheTown })).toEqual({
      kind: "creature",
      creature: "wren",
    });
    expect(focusOf({ items: [], chosen: "moss", ...inTheTown })).toEqual({
      kind: "creature",
      creature: "moss",
    });
    expect(focusOf({ items: [], chosen: undefined, ...inTheTown })).toBeUndefined();
  });

  it("is the building of the item's project where it stands in the town", () => {
    const there = inState(
      feedItem("e", 6, { creature: "wren", project: "app", directory: "/work/app" }),
      "delivered",
      9,
    );
    expect(focusOf({ items: [working, there], chosen: undefined, ...inTheTown })).toEqual({
      kind: "place",
      place: { kind: "project", creature: "wren", directory: "/work/app" },
    });
  });
});
