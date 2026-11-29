import type { Kit } from "../../kit.ts";
import { sketchKit } from "../sketch/kit.ts";
import type { SketchStyle } from "../sketch/style.ts";
import { decoRoseColours, decoSilverColours } from "./colours.ts";

const decoStyle: SketchStyle = {
  roof: "step",
  frames: false,
  ribbon: false,
  ownLight: false,
  sign: false,
  antenna: false,
  awning: false,
  plants: false,
  piers: true,
  stone: true,
  blade: true,
  inlay: true,
};

export const decoSilverKit: Kit = sketchKit(
  "deco-silver",
  "Deco Silver",
  decoStyle,
  decoSilverColours,
);

export const decoRoseKit: Kit = sketchKit("deco-rose", "Deco Rose", decoStyle, decoRoseColours);
