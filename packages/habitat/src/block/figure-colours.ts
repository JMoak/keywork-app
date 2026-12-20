import { mixHex } from "./colour.ts";
import type { Appearance } from "./kit.ts";

const sheet = {
  night: ["#c084fc", "#60a5fa", "#22d3ee", "#2dd4bf", "#a3e635", "#fb923c", "#f472b6", "#fde047"],
  day: ["#a855f7", "#3b82f6", "#06b6d4", "#14b8a6", "#84cc16", "#f97316", "#ec4899", "#eab308"],
  shadow: "#12102a",
  paper: "#fff6ea",
};

export function coatRamps(appearance: Appearance): ReadonlyArray<Readonly<Record<string, string>>> {
  return sheet[appearance].map((base) => ({
    "coat.o": mixHex(sheet.shadow, base, 0.13),
    "coat.d": mixHex(base, sheet.shadow, 0.5),
    "coat.m": mixHex(base, sheet.shadow, 0.24),
    "coat.b": base,
    "coat.l": mixHex(base, sheet.paper, 0.34),
    "coat.h": mixHex(base, sheet.paper, 0.68),
    "coat.w": sheet.paper,
  }));
}
