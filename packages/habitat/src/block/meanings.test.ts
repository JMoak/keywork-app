import { describe, expect, it } from "vitest";
import { raisedEye, restCamera } from "./camera.ts";
import { drawList, viewOf } from "./draw-list.ts";
import { figureNames } from "./figure-art.ts";
import { hitAt, lineAt, pointFor } from "./hit.ts";
import { decoSilverKit, kits } from "./kits/index.ts";
import type { Land } from "./map/lands.ts";
import { mapScene } from "./map/scene.ts";
import { townLines, workMarkLine } from "./meanings.ts";
import { blockScene } from "./scene.ts";
import { noon, plotProjects, sketchTown, slugOf } from "./testing.ts";

const input = { kit: decoSilverKit, appearance: "night", now: noon } as const;

describe("words under the pointer", () => {
  it("adds the direction of work outside the picture to its own mark", () => {
    expect(workMarkLine("working", "left")).toBe("three dots · working now · off the left edge");
    expect(workMarkLine("needs-you", "top")).toBe(
      "exclamation mark · needs you · above the picture",
    );
    expect(workMarkLine("delivered", "right")).toBe(
      "check mark · finished work is waiting for you · off the right edge",
    );
    expect(workMarkLine("working")).toBe("three dots · working now");
  });

  it("follows the current conversation and the porch bell without replaying a stale title", () => {
    const state = sketchTown(2);
    const threads = Object.fromEntries(
      Object.entries(state.threads).map(([id, thread]) => [
        id,
        { ...thread, title: "Event\nrequirements" },
      ]),
    );
    const lines = (quiet: boolean, active: boolean) => {
      const world = blockScene(
        { ...state, threads: active ? threads : {}, house: { ...state.house, offsetMinutes: 300 } },
        {
          ...input,
          porch: { quiet, note: true },
        },
      ).world;
      return townLines(drawList(world, restCamera(0, 0), viewOf(world, 960, 600, 0))).join("\n");
    };
    expect(lines(false, true)).toContain("c00 · working on “Event requirements” since 06:50");
    expect(lines(false, true)).toContain("porch bell · someone needs you");
    expect(lines(true, true)).toContain("porch bell · quiet hours");
    expect(lines(false, false)).not.toMatch(/Event requirements|lit window|smoke/);
  });

  it("keeps the same press on a workshop wall while its lamp and window tell different things", () => {
    const state = sketchTown(1);
    const world = blockScene(
      {
        ...state,
        storehouse: { ...state.storehouse, kept: { shelved: 0, unopened: { [slugOf(0)]: 1 } } },
      },
      input,
    ).world;
    const list = drawList(world, restCamera(0, 0), viewOf(world, 900, 600, 0));
    const wall = list.quads.find(
      (q) =>
        q.hit?.target.kind === "workshop" &&
        q.caption?.areas?.some((a) => a.line.includes("door lamp")),
    );
    if (!wall) throw new Error("missing door lamp");
    const alone = { ...list, quads: [wall] };
    const [a, b, c, d, e, f] = wall.matrix;
    for (const mark of ["door lamp", "lit window"]) {
      const area = wall.caption?.areas?.find((area) => area.line.includes(mark));
      if (!area) throw new Error(mark);
      const u = area.x + area.width / 2;
      const v = area.y + area.height / 2;
      const x = a * u + c * v + e;
      const y = b * u + d * v + f;
      expect(lineAt(alone, x, y)).toContain(mark);
      expect(hitAt(alone, x, y)).toEqual(wall.hit);
    }
  });

  it("leaves every pixel of an unopened delivery lamp clear of the blade and resident", () => {
    const state = sketchTown(1);
    const slug = slugOf(0);
    const first = state.creatures[slug];
    if (!first) throw new Error("missing resident");
    for (const kit of kits) {
      for (const skin of figureNames) {
        const { world } = blockScene(
          {
            ...state,
            creatures: { [slug]: { ...first, skin } },
            threads: {},
            storehouse: { ...state.storehouse, kept: { shelved: 0, unopened: { [slug]: 1 } } },
          },
          { ...input, kit },
        );
        for (const scale of [2, 3]) {
          const list = drawList(world, restCamera(0, 0), viewOf(world, 1200, 700, 0, { scale }));
          const wall = list.quads.find((q) =>
            q.caption?.areas?.some((m) => m.line.includes("door lamp")),
          );
          const lamp = wall?.caption?.areas?.find((m) => m.line.includes("door lamp"));
          if (!wall || !lamp) throw new Error(`missing lamp for ${kit.id} ${skin}`);
          expect(lamp).toMatchObject({ x: 16, width: 5, height: 9 });
          const [, , , , x, y] = wall.matrix;
          for (let u = 0; u < lamp.width; u++) {
            for (let v = 0; v < lamp.height; v++) {
              expect(lineAt(list, x + lamp.x + u + 0.5, y + lamp.y + v + 0.5)).toBe(lamp.line);
            }
          }
        }
      }
    }
  });

  it("finds a visible pixel on each named teaching target", () => {
    const state = sketchTown(3);
    const { world } = blockScene(
      {
        ...state,
        storehouse: { ...state.storehouse, kept: { shelved: 0, unopened: { c00: 1 } } },
      },
      input,
    );
    const list = drawList(world, restCamera(0, 0), viewOf(world, 1200, 700, 0));
    for (const [kind, slug, words] of [
      ["creature", "c01", "c01 ·"],
      ["window", "c00", "lit window"],
      ["bell", undefined, "porch bell"],
      ["mill", undefined, "mill ·"],
      ["lamp", "c00", "door lamp"],
    ] as const) {
      const at = pointFor(list, kind, slug);
      if (!at) throw new Error(`missing pixel on ${kind}`);
      expect(lineAt(list, at.x, at.y)).toBe(at.line);
      expect(at.line).toContain(words);
    }
    expect(pointFor(list, "lamp", "c99")).toBeUndefined();
  });

  it("names remote machines and explains their actual crossings without adding a press", () => {
    const town = blockScene(sketchTown(1), input).world;
    const home: Land = {
      name: "desk",
      kind: "home",
      online: true,
      id: "a",
      system: undefined,
      answers: true,
      version: undefined,
      place: undefined,
      lane: { kind: "here" },
    };
    const peer: Land = {
      ...home,
      name: "loft",
      kind: "hall",
      id: "b",
      place: 0,
      lane: { kind: "direct" },
      lends: true,
    };
    for (const online of [true, false]) {
      const { world } = mapScene({ ...input, town, lands: [home, { ...peer, online }] });
      const lines = townLines(drawList(world, restCamera(0, 0), viewOf(world, 960, 600, 0)));
      expect(lines).toContain("desk · home");
      expect(lines).toContain(`bridge to loft · ${online ? "direct connection" : "offline"}`);
      expect(lines.join("\n")).toContain(
        `loft · ${online ? "online · Stead answers" : "offline"} · the mill lends models`,
      );
    }
  });

  it("gives every kind of press a nonempty line in every kit", () => {
    const site = { id: "C:/work/garden", floors: 1, lit: true };
    for (const kit of kits) {
      const { world } = blockScene(sketchTown(4), {
        ...input,
        kit,
        projects: { c00: [site], c03: [site] },
        monument: 1,
      });
      const seen = new Set<string>();
      for (const quarter of [0, 1, 2, 3]) {
        const list = drawList(
          world,
          restCamera(quarter, raisedEye),
          viewOf(world, 1024, 700, raisedEye),
        );
        for (const { hit, caption, width, height } of list.quads) {
          if (caption?.areas) {
            expect(
              caption.areas.every(
                (area) =>
                  area.x >= 0 &&
                  area.y >= 0 &&
                  area.x + area.width <= width &&
                  area.y + area.height <= height,
              ),
            ).toBe(true);
          }
          if (!hit) continue;
          seen.add(hit.target.kind);
          expect(caption?.line.trim(), hit.target.kind).toBeTruthy();
        }
        expect(townLines(list).every((line) => line.trim() && !/[\\/\r\n]/.test(line))).toBe(true);
      }
      expect([...seen].sort(), kit.id).toEqual([
        "council",
        "creature",
        "house",
        "mill",
        "monument",
        "shed",
        "storehouse",
        "workshop",
      ]);
    }
  });

  it("covers the marks on the street and on the sides of a building", () => {
    const world = blockScene(sketchTown(6), {
      ...input,
      monument: 2,
      projects: { [slugOf(0)]: plotProjects(0) },
    }).world;
    const lines = [0, 1, 2, 3].flatMap((turn) =>
      [0, raisedEye].flatMap((eye) =>
        townLines(drawList(world, restCamera(turn, eye), viewOf(world, 1200, 700, eye))),
      ),
    );
    for (const mark of [
      "first night worked through",
      "first delivery",
      "first chore",
      "lit sign",
      "smoke",
      "flag",
      "road",
      "porch light",
      "porch bell",
      "storehouse",
      "crates",
      "green",
      "mill",
      "roots",
      "shelf",
      "board",
      "workbench",
    ]) {
      expect(
        lines.some((line) => line.includes(mark)),
        mark,
      ).toBe(true);
    }
  });
});
