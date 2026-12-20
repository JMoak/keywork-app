import type { PoseName } from "../pose/skin.ts";
import { posesInASheet, sheetClips } from "../skins/clips.ts";
import type { FigureName } from "./figure-art.ts";
import { poseSheets } from "./figure-poses.ts";
import { type Sprite, tickMs } from "./model.ts";
import { mirrored, textureFromRows, textureMemo } from "./texture.ts";

export const poseColours: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(poseSheets).flatMap(([name, sheets]) =>
    sheets.flatMap((sheet, set) =>
      Object.entries(sheet.fixed).map(([glyph, value]) => [fixed(name, set, glyph), value]),
    ),
  ),
);

export function poseFrame(name: FigureName, index: number, flip = false) {
  return memo(`${name}|${index}|${flip}`, () => {
    const set = Math.floor(index / posesInASheet);
    const sheet = poseSheets[name][set];
    const rows = sheet?.frames[index % posesInASheet];
    if (!sheet || !rows) throw new Error(`Missing ${name} pose ${index}`);
    const legend = Object.fromEntries([
      ...Array.from("odmblhw", (glyph) => [glyph, `coat.${glyph}`]),
      ...Object.keys(sheet.fixed).map((glyph) => [glyph, fixed(name, set, glyph)]),
    ]);
    const frame = textureFromRows(rows, legend);
    return flip ? mirrored(frame) : frame;
  });
}

export function poseSprite(name: FigureName, pose: PoseName, right: boolean): Sprite {
  const { beats, beatMs } = sheetClips[pose];
  const unique = [...new Set(beats)];
  const frames = unique.map((index) => poseFrame(name, index, right));
  const first = frames[0];
  if (!first) throw new Error(`Empty pose ${pose}`);
  const hold = pose === "walk-left" || pose === "walk-right" ? 1 : beatMs / tickMs;
  return {
    x: 0,
    y: 0,
    z: 0,
    frames,
    left: -first.width / 2,
    top: 1 - first.height,
    sequence:
      frames.length === 1 ? [] : beats.flatMap((beat) => Array(hold).fill(unique.indexOf(beat))),
    phase: 0,
    rest: 0,
  };
}

const memo = textureMemo(512);

function fixed(name: string, set: number, glyph: string) {
  return `pose.${name}.${set}.${glyph}`;
}
