import { figureFixed } from "./figure-turns.ts";

// The turnaround's glyphs: the coat's own six tones and the few fixed colours every figure shares,
// then each figure's own fixed colours from the sheet.
const figureLegend: Readonly<Record<string, string>> = {
  o: "coat.o",
  e: "coat.o",
  d: "coat.d",
  m: "coat.m",
  b: "coat.b",
  l: "coat.l",
  h: "coat.h",
  w: "coat.w",
  k: "wood",
  c: "slateDk",
  a: "lamp",
  g: "leafHi",
};

export function turnLegend(name: string): Record<string, string> {
  const legend = { ...figureLegend };
  for (const role of Object.keys(figureFixed)) {
    const [, owner, glyph] = role.split(".");
    if (owner === name && glyph) legend[glyph] = role;
  }
  return legend;
}
