import { mixHex } from "../../colour.ts";
import type { KitColours } from "../../kit.ts";
import { asksAmber, gold, metals } from "./colours.ts";

export interface SketchColours {
  readonly bg: string;
  readonly ink: string;
  readonly paper: string;
  readonly star: string | undefined;
  readonly grass: string;
  readonly soil: string;
  readonly rock: string;
  readonly path: string;
  readonly cobble: string;
  readonly plaster: string;
  readonly timber: string;
  readonly wood: string;
  readonly slate: string;
  readonly stone: string;
  readonly glass: string;
  readonly lamp: string;
  readonly accent: string;
  readonly err: string;
  readonly leaf: string;
  readonly chalk: string;
  readonly smoke: string;
  readonly trim?: string;
  readonly trimLo?: string;
  readonly gold?: string;
  readonly hues: readonly string[];
  readonly sky: readonly string[];
  readonly orb: string | undefined;
  readonly orbSlit?: boolean;
  readonly orbRays?: boolean;
  readonly pool: string | undefined;
  readonly haze: number;
  readonly shadow: number;
}

export function derived(base: SketchColours, night: boolean): KitColours {
  const toward = (from: string, to: string, share: number): string => mixHex(from, to, share);
  const { ink, paper } = base;
  const trim = base.trim ?? base.timber;
  const reward = base.gold ?? (night ? gold.night : gold.day);
  const roles: Record<string, string> = {
    ink,
    paper,
    water: toward(base.leaf, paper, 0.6),
    grass: base.grass,
    grassHi: toward(base.grass, paper, 0.18),
    grassLo: toward(base.grass, ink, 0.22),
    ashlarLight: toward(base.rock, base.stone, 0.66),
    ashlar: toward(base.rock, base.stone, 0.39),
    ashlarDark: toward(base.rock, base.stone, 0.19),
    mortar: toward(base.rock, ink, 0.23),
    keel: toward(toward(base.rock, base.slate, 0.24), ink, 0.47),
    sunEdge: toward(base.lamp, paper, 0.76),
    castShadow: toward(toward(base.slate, base.accent, 0.32), base.path, 0.36),
    moonDust: toward(base.orb ?? paper, base.accent, 0.21),
    moonStone: toward(base.orb ?? paper, base.accent, 0.4),
    moonLimb: toward(base.orb ?? paper, base.slate, 0.22),
    ...cloudsOf(base, night),
    soil: base.soil,
    soilLo: toward(base.soil, ink, 0.2),
    rock: base.rock,
    rockLo: toward(base.rock, ink, 0.22),
    path: base.path,
    pathLo: toward(base.path, ink, 0.2),
    cobble: base.cobble,
    cobbleLo: toward(base.cobble, ink, 0.24),
    cobbleInlay: trim,
    plaster: base.plaster,
    plasterHi: toward(base.plaster, paper, 0.3),
    timber: base.timber,
    timberDk: toward(base.timber, ink, 0.3),
    wood: base.wood,
    woodHi: toward(base.wood, paper, 0.25),
    woodDk: toward(base.wood, ink, 0.28),
    slate: base.slate,
    slateDk: toward(base.slate, ink, 0.5),
    stone: base.stone,
    glass: base.glass,
    glint: toward(base.glass, paper, 0.3),
    lamp: base.lamp,
    lampHi: toward(base.lamp, paper, 0.6),
    accent: base.accent,
    // What needs the keeper: the window's amber on a plate of the kit's ink.
    asks: asksAmber,
    asksPlate: ink,
    err: base.err,
    leaf: base.leaf,
    leafHi: night ? toward(base.leaf, paper, 0.25) : toward(base.leaf, base.lamp, 0.4),
    leafLo: toward(base.leaf, ink, 0.22),
    chalk: base.chalk,
    smoke: base.smoke,
    trim,
    trimHi: toward(trim, paper, 0.4),
    trimLo: base.trimLo ?? toward(trim, ink, 0.42),
    gold: reward,
    goldHi: toward(reward, paper, 0.55),
    goldDk: toward(reward, ink, 0.38),
    ...(base.star === undefined ? {} : { star: base.star }),
    ...(base.pool === undefined ? {} : { pool: base.pool }),
  };
  return {
    night,
    ground: base.bg,
    roles,
    hues: base.hues,
    ramps: { slate: base.slate, accent: base.accent, ...metals, golden: reward },
    sky: base.sky,
    orb: base.orb,
    orbSlit: base.orbSlit === true,
    orbRays: base.orbRays === true,
    star: base.star,
    pool: base.pool,
    haze: base.haze,
    shadow: base.shadow,
  };
}

function cloudsOf(base: SketchColours, night: boolean): Record<string, string> {
  const { paper } = base;
  if (night) {
    const air = base.sky[0] ?? base.bg;
    return { cloud: mixHex(air, base.slate, 0.16), cloudLit: mixHex(air, base.slate, 0.3) };
  }
  const air = base.sky.at(-1) ?? base.bg;
  return {
    cloud: mixHex(paper, base.sky[0] ?? paper, 0.31),
    cloudLit: paper,
    cloudLo: mixHex(mixHex(paper, air, 0.7), base.slate, 0.12),
  };
}
