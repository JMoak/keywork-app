import { firstKit, kits } from "@keywork-app/habitat/block";
import { sketchTown } from "@keywork-app/habitat/block/testing";
import { expect, it } from "vitest";
import { feedItem } from "../feed/testing.ts";
import { keyworkDay, keyworkNight, themeVariables } from "../theme/index.ts";
import { mixOklab } from "../theme/oklab.ts";
import { nativeTownFrame } from "./native-town.ts";

function palette(appearance: "dark" | "light" = "dark") {
  const theme = themeVariables(appearance === "dark" ? keyworkNight : keyworkDay);
  return { read: (name: string) => theme[name] ?? "", appearance, mix: mixOklab };
}

const hue = () => ({ hue: 4 });
const colors = palette();

it("maps presses to the court order and follows the first visible resident when paging", () => {
  const town = { kit: firstKit, world: sketchTown(7), order: ["c06", "c02", "c01"] };
  const frame = (page: number, slug?: string) => nativeTownFrame(town, [], hue, colors, page, slug);
  const first = frame(-1);
  expect([...first.picks]).toEqual([
    [1, "c06"],
    [2, "c02"],
    [3, "c01"],
  ]);
  expect(first.page).toBe(0);
  expect(first.pages).toBe(3);
  expect(first.scene).toContain("wheel 0 5");
  expect(first.scene).toBe(frame(0, "c06").scene);
  expect(first.scene).not.toBe(frame(0, "c02").scene);
  const second = frame(1, "c02");
  expect(second.scene).toContain("wheel 4 5");
  expect(second.scene).toBe(frame(1, second.picks.get(1)).scene);
  const last = frame(21);
  expect(last.page).toBe(2);
  expect(last.scene).toContain("wheel 4 0");
  expect([...last.picks]).toEqual([[1, "c05"]]);
});

it("turns the same habitat through four positions without changing hit identity or activity", () => {
  const town = { kit: firstKit, world: { ...sketchTown(1), threads: {} } };
  const live = [
    feedItem("request", 2, {
      creature: "c00",
      state: "needs-you",
      title: "Read the note\nhit 0 0 1 1 33",
    }),
    feedItem("old", 1, { creature: "c00", state: "replied", putAwayAt: "then" }),
  ];
  const frame = (quarter: number) =>
    nativeTownFrame(town, live, hue, colors, 0, undefined, true, quarter);
  const first = frame(0);
  expect(first.scene).toContain("Needs you");
  expect(first.scene).toContain("1 update");
  expect(first.scene).toContain("Read the note hit 0 0");
  expect([...first.activityPicks]).toEqual([[25, live[0]]]);
  expect(first.scene).toContain("hit 323 188 224 35 25");
  expect(frame(1).activityPicks).toEqual(first.activityPicks);
  expect(first.scene).not.toContain("\nhit 0 0");
  expect(first.scene).not.toContain("work old");
  expect(first.scene).toContain("Esc  Feed");
  expect(new Set([0, 1, 2, 3].map((turn) => frame(turn).scene)).size).toBe(4);
  expect(frame(-1).scene).toBe(frame(3).scene);
  expect(frame(4).scene).toBe(first.scene);
  expect(frame(1).picks).toEqual(first.picks);
});

it("fits the largest animated residents and every town kit inside a single Vignette scene", () => {
  const base = sketchTown(3);
  const creatures = Object.fromEntries(
    Object.entries(base.creatures).map(([slug, c]) => [
      slug,
      { ...c, skin: "newfie", name: "🐕".repeat(130) },
    ]),
  );
  const world = { ...base, creatures, threads: {} };
  const live = Object.keys(creatures).map((creature, index) =>
    feedItem(creature, index, { creature, state: "replied" }),
  );
  for (const kit of kits) {
    const { scene } = nativeTownFrame(
      { kit, world },
      live,
      hue,
      palette("light"),
      0,
      undefined,
      false,
    );
    expect(new TextEncoder().encode(scene).length).toBeLessThanOrEqual(262144);
    const lines = scene.trimEnd().split("\n").slice(1);
    expect(lines.length).toBeLessThanOrEqual(8192);
    expect(lines.filter((line) => line.startsWith("sprite "))).toHaveLength(3);
    expect(
      lines.filter((line) => line.startsWith("hit ")).map((line) => line.split(" ").at(-1)),
    ).toEqual(["17", "1", "2", "3", "22", "23"]);
    const outside = lines.filter((line) => {
      const [x = 0, y = 0, w = 0, h = 0] = line.split(" ", 5).slice(1).map(Number);
      return !(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 560 && y + h <= 360);
    });
    expect(outside).toEqual([]);
  }
});
