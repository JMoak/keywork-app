import type { PoseName } from "../pose/skin.ts";
import { posesInASheet, sheetClips } from "../skins/clips.ts";
import type { FigureName } from "./figure-art.ts";
import { turnLegend } from "./figure-legend.ts";
import { poseSheets } from "./figure-poses.ts";
import { figureTurns } from "./figure-turns.ts";
import { type Sprite, tickMs } from "./model.ts";
import { mirrored, textureFromRows, textureMemo } from "./texture.ts";

export const poseColours: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(poseSheets).flatMap(([name, sheets]) =>
    sheets.flatMap((sheet, set) =>
      Object.entries(sheet.fixed).map(([glyph, value]) => [fixed(name, set, glyph), value]),
    ),
  ),
);

// A clip's beat past the two sheets (the look clip's gaze) is a view of the figure's own
// turnaround: beat 24 + n draws the turnaround's aspect n.
const turnaround = posesInASheet * 2;

export function poseFrame(name: FigureName, index: number, flip = false) {
  return memo(`${name}|${index}|${flip}`, () => {
    if (index >= turnaround) {
      const rows = figureTurns[name]?.[index - turnaround];
      if (!rows) throw new Error(`Missing ${name} turn ${index - turnaround}`);
      const frame = textureFromRows(rows, turnLegend(name));
      return flip ? mirrored(frame) : frame;
    }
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

const reaches = new Map<FigureName, number>();

/**
 * How far a figure's widest frame reaches either side of its foot, in whole figure pixels, over
 * every pose and every view of its turnaround in either facing. A column twice this wide, with the
 * foot in its middle, holds everything the figure ever draws.
 */
export function figureReach(name: FigureName): number {
  const known = reaches.get(name);
  if (known !== undefined) return known;
  let reach = 0;
  const views = turnaround + (figureTurns[name]?.length ?? 0);
  for (let index = 0; index < views; index++) {
    // Each view is drawn with its foot at the middle of its frame; a mirrored frame reaches as far
    // the other way, so one facing measures both.
    const frame = poseFrame(name, index);
    for (let i = 0; i < frame.indices.length; i++) {
      if (!frame.indices[i]) continue;
      const x = i % frame.width;
      reach = Math.max(reach, Math.abs(x - frame.width / 2), Math.abs(x + 1 - frame.width / 2));
    }
  }
  const whole = Math.ceil(reach);
  reaches.set(name, whole);
  return whole;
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
