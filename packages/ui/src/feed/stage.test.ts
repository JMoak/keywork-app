import type { FeedItem } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import { createFeedStage } from "./stage.ts";
import { feedItem, inState } from "./testing.ts";

const pitch = 70;

function aList(reducedMotion = false) {
  const list = document.createElement("div");
  const ghosts = document.createElement("div");
  const frames: Array<() => void> = [];
  let at = 0;
  const stage = createFeedStage(
    { list: () => list, ghosts: () => ghosts },
    {
      tick: (frame) => void frames.push(frame),
      now: () => at,
      reducedMotion: () => reducedMotion,
      moodOf: () => "brisk",
    },
  );
  const rowOf = (id: string): HTMLElement => {
    const row = document.createElement("div");
    row.dataset.item = id;
    Object.defineProperties(row, {
      offsetTop: { get: () => [...list.children].indexOf(row) * pitch },
      offsetHeight: { get: () => pitch - 8 },
    });
    return row;
  };
  const releases = new Map<string, () => void>();
  return {
    stage,
    ghosts,
    row: (id: string) => list.querySelector<HTMLElement>(`[data-item="${id}"]`) as HTMLElement,
    put: (id: string, place = list.children.length): void => {
      const row = rowOf(id);
      list.insertBefore(row, list.children[place] ?? null);
      releases.set(id, stage.hold(id, row));
    },
    take: (id: string): void => {
      list.querySelector(`[data-item="${id}"]`)?.remove();
      releases.get(id)?.();
    },
    move: (id: string, place: number): void => {
      const row = list.querySelector(`[data-item="${id}"]`) as HTMLElement;
      row.remove();
      list.insertBefore(row, list.children[place] ?? null);
    },
    advance: (ms: number): void => {
      for (const until = at + ms; at < until; ) {
        at = Math.min(until, at + 16);
        for (const frame of frames.splice(0)) frame();
      }
    },
  };
}

const added = (id: string, seq: number): { item: FeedItem; was: undefined; why: "added" } => ({
  item: inState(feedItem(id, seq), "delivered", seq),
  was: undefined,
  why: "added",
});

const shownAt = (row: HTMLElement): number =>
  Number(row.style.opacity === "" ? 1 : row.style.opacity);

function drawnAt(row: HTMLElement): { across: number; down: number; scale: number } {
  const [, across = "0", down = "0", scale = "1"] =
    /translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0\) scale\(([\d.]+)\)/.exec(row.style.transform) ??
    [];
  return { across: Number(across), down: Number(down), scale: Number(scale) };
}

describe("the feed's list in motion", () => {
  it("draws what is there at the start with no arrival", () => {
    const { stage, put, row } = aList();
    put("old");
    stage.settle();
    expect(row("old").style.opacity).toBe("");
    expect(row("old").style.transform).toBe("");
    expect(stage.resting()).toBe(true);
  });

  it("lets three in, in reading order a slight gap apart, each in its own place while the rest make room", () => {
    const { stage, put, row, advance } = aList();
    put("old");
    stage.settle();
    for (const [place, id] of ["a", "b", "c"].entries()) put(id, place);
    stage.entered([added("a", 2), added("b", 3), added("c", 4)]);
    stage.settle();

    expect(["a", "b", "c"].map((id) => shownAt(row(id)))).toEqual([0, 0, 0]);
    expect(drawnAt(row("old")).down).toBe(-3 * pitch);

    advance(32);
    expect(shownAt(row("a"))).toBeGreaterThan(0);
    expect(shownAt(row("b"))).toBe(0);
    advance(16);
    expect(shownAt(row("b"))).toBeGreaterThan(0);
    expect(shownAt(row("c"))).toBe(0);
    advance(16);
    expect(shownAt(row("c"))).toBeGreaterThan(0);
    expect(drawnAt(row("a"))).toMatchObject({ across: 0, down: 0 });
    expect(drawnAt(row("a")).scale).toBeLessThan(1);

    advance(500 - 64);
    for (const id of ["a", "b", "c", "old"]) {
      expect(Math.abs(drawnAt(row(id)).down)).toBeLessThan(0.5);
      expect(drawnAt(row(id)).scale).toBeCloseTo(1, 2);
      expect(shownAt(row(id))).toBe(1);
    }
    advance(300);
    expect(stage.resting()).toBe(true);
  });

  it("carries an item whose state changed to its new place first and plays its move there", () => {
    const { stage, put, row, move, advance } = aList();
    for (const id of ["top", "middle", "moved"]) put(id);
    stage.settle();
    move("moved", 0);
    const stopped = inState(feedItem("moved", 5), "stopped", 5);
    stage.entered([{ item: stopped, was: feedItem("moved", 1), why: "state" }]);
    stage.settle();

    expect(drawnAt(row("moved")).down).toBe(2 * pitch);
    expect(row("moved").hasAttribute("data-riding")).toBe(true);
    advance(288);
    expect(drawnAt(row("moved")).across).toBe(0);
    advance(64);
    expect(drawnAt(row("moved")).across).not.toBe(0);
    expect(row("moved").hasAttribute("data-riding")).toBe(false);
    advance(700);
    expect(stage.resting()).toBe(true);
  });

  it("moves nothing for a new line alone", () => {
    const { stage, put, row } = aList();
    for (const id of ["one", "two"]) put(id);
    stage.settle();
    stage.entered([{ item: feedItem("two", 6), was: feedItem("two", 1), why: "line" }]);
    stage.settle();
    expect(row("two").style.transform).toBe("");
    expect(stage.resting()).toBe(true);
  });

  it("fades what left where it stood while the rest close the gap, and quietly for one the engine aged", () => {
    const { stage, put, take, row, ghosts, advance } = aList();
    for (const id of ["gone", "stays"]) put(id);
    stage.settle();
    take("gone");
    stage.left([{ item: { ...feedItem("gone", 7), aged: true }, quietly: true }]);
    stage.settle();

    const ghost = ghosts.querySelector<HTMLElement>("[data-ghost]") as HTMLElement;
    expect(ghost.style.top).toBe("0px");
    expect(drawnAt(row("stays")).down).toBe(pitch);
    advance(100);
    expect(shownAt(ghost)).toBeLessThan(1);
    expect(ghost.style.transform).toBe("");
    advance(600);
    expect(ghosts.children).toHaveLength(0);
    expect(row("stays").style.transform).toBe("");
  });

  it("changes only opacity when motion is reduced", () => {
    const { stage, put, row, advance } = aList(true);
    put("old");
    stage.settle();
    put("new", 0);
    stage.entered([added("new", 2)]);
    stage.settle();
    expect(row("old").style.transform).toBe("");
    advance(32);
    expect(shownAt(row("new"))).toBeGreaterThan(0);
    expect(row("new").style.transform).toBe("");
    advance(200);
    expect(row("new").style.opacity).toBe("");
  });
});
