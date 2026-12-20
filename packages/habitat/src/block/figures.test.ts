import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { aspects } from "./figure-art.ts";
import { poseSheets } from "./figure-poses.ts";
import { figureTurns } from "./figure-turns.ts";
import {
  critterParts,
  type Doing,
  figureArts,
  figureFor,
  figureNames,
  seenFrom,
} from "./figures.ts";
import { firstKit, kits } from "./kits/index.ts";
import { identityRamp } from "./model.ts";
import { resolveBlockPalette } from "./palette.ts";
import { poseFrame } from "./poses.ts";
import { pageGround } from "./testing.ts";
import { roleAt } from "./texture.ts";

const doings: readonly Doing[] = ["work", "porch", "walk", "nap", "idle", "wait", "blocked", "sit"];

describe("the creatures in the town", () => {
  it("paints the Stead World sheet pixel for pixel in every aspect", () => {
    const turns = [...figureNames].sort().map((name) => figureTurns[name]);
    const sheetDigest = "bebe3f2ffdb53d0261c510b138ef639ae62ead11daf543ba24a8431e151c2e1e";
    expect(createHash("sha256").update(JSON.stringify(turns)).digest("hex")).toBe(sheetDigest);
    for (const name of figureNames) {
      const parts = critterParts(figureArts[name], "idle", 0);
      for (const [i, aspect] of aspects.entries()) {
        const [body] = seenFrom(parts, i);
        const frame = body && "sprite" in body && body.sprite.frames[0];
        if (!frame) throw new Error(`${name} ${aspect}`);
        const rows = Array.from({ length: frame.height }, (_, y) =>
          Array.from({ length: frame.width }, (_, x) => {
            const role = roleAt(frame, x, y);
            if (!role) return ".";
            return role.replace(/^coat\./, "").replace(`fixed.${name}.`, "");
          }).join(""),
        );
        expect(rows, `${name} ${aspect}`).toEqual(figureTurns[name]?.[i]);
      }
    }
  });

  it("keeps all 216 pose frames and their fixed colours pixel for pixel", () => {
    const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
    const sheets = figureNames.map((name) =>
      poseSheets[name].map((s) => [
        Object.fromEntries(Object.entries(s.fixed).map(([key, n]) => [key, hex(n)])),
        s.frames,
      ]),
    );
    expect(createHash("sha256").update(JSON.stringify(sheets)).digest("hex")).toBe(
      "e622b9d1450eecf6cc6b7ff4661fa1c8c6d1bc85f743a41a0a26a42ac3aa1e64",
    );
    const palette = resolveBlockPalette(firstKit, "night");
    for (const name of figureNames) {
      for (const [set, sheet] of poseSheets[name].entries()) {
        for (const [i, rows] of sheet.frames.entries()) {
          const art = poseFrame(name, set * 12 + i);
          const drawn = Array.from({ length: art.height }, (_, y) =>
            Array.from({ length: art.width }, (_, x) => {
              const role = roleAt(art, x, y);
              return role ? role.split(".").at(-1) : ".";
            }).join(""),
          );
          expect(drawn, `${name} ${set} ${i}`).toEqual(rows);
          for (const [glyph, colour] of Object.entries(sheet.fixed)) {
            expect(palette.colourOf(`pose.${name}.${set}.${glyph}`, undefined)).toBe(hex(colour));
          }
        }
      }
    }
  });

  it("keeps the up-close ramp steps and a distinct dark outline for every coat", () => {
    const night = resolveBlockPalette(firstKit, "night");
    expect(
      ["d", "m", "b", "l", "h", "w"].map((step) => night.colourOf(`coat.${step}`, identityRamp(0))),
    ).toEqual(["#694a93", "#9668ca", "#c084fc", "#d5abf6", "#ebd2f0", "#fff6ea"]);
    for (const kit of kits)
      for (const light of ["night", "day"] as const) {
        const palette = resolveBlockPalette(kit, light);
        const outlines = new Set(
          Array.from({ length: 8 }, (_, i) => palette.colourOf("coat.o", identityRamp(i))),
        );
        expect(outlines.size).toBe(8);
        expect(outlines.has(palette.colours.roles.ink)).toBe(false);
      }
  });

  it("draws a retired look as one of the nine, the same one for the same seed", () => {
    expect(figureNames).toEqual([
      "cairn",
      "tessera",
      "folio",
      "purl",
      "hush",
      "knot",
      "beaver",
      "newfie",
      "hippo",
    ]);
    for (const look of ["kid", "carter", "joiner", "placeholder", "constructor", undefined]) {
      for (const seed of [0, 1, 8, 9, 25, 4_000_000_000, -1]) {
        const drawn = figureFor(look, seed);
        expect(drawn, `${look} ${seed}`).toBe(figureArts[figureNames[(seed >>> 0) % 9] ?? "cairn"]);
        expect(figureFor(look, seed), `${look} ${seed}`).toBe(drawn);
      }
    }
    expect(figureFor("kid", 6).name).toBe("beaver");
    expect(figureFor("hippo", 6).name).toBe("hippo");
  });

  it("paints every figure in every doing from roles each kit resolves, in any of the eight colours", () => {
    for (const kit of kits) {
      for (const appearance of ["night", "day"] as const) {
        const palette = resolveBlockPalette(kit, appearance, pageGround[appearance]);
        for (const figure of Object.values(figureArts)) {
          for (const doing of doings) {
            for (const part of critterParts(figure, doing, 3)) {
              if (!("sprite" in part)) continue;
              for (const frame of part.sprite.frames) {
                for (const role of frame.roles) {
                  for (let identity = 0; identity < 8; identity += 1) {
                    expect(
                      palette.colourOf(role, identityRamp(identity)),
                      `${kit.id} ${appearance} ${figure.name} ${doing} ${role}`,
                    ).toBeDefined();
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  it("keeps each figure's body inside its own frame, standing on its spot", () => {
    for (const figure of Object.values(figureArts)) {
      for (const doing of doings) {
        const [body] = critterParts(figure, doing, 0);
        if (body === undefined || !("sprite" in body)) throw new Error(figure.name);
        const rows =
          doing === "idle"
            ? figure.rows
            : poseSheets[figure.name as keyof typeof poseSheets][
                doing === "work" || doing === "nap" ? 0 : 1
              ]?.frames[0];
        if (!rows) throw new Error(figure.name);
        const width = Math.max(...rows.map((row) => row.length));
        const frame = body.sprite.frames[0];
        expect(frame?.width, `${figure.name} ${doing}`).toBe(width);
        expect(body.sprite.left, `${figure.name} ${doing}`).toBe(-width / 2);
        const bottom = figure.hover && doing === "idle" ? -figure.hover * 2 : 0;
        expect(body.sprite.top + (frame?.height ?? 0) - 1, `${figure.name} ${doing}`).toBe(bottom);
      }
    }
  });
});
