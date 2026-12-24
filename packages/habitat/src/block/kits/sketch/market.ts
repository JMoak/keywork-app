import {
  jarsPerStall,
  type MarketConstruction,
  type MarketSpec,
  type SpriteArt,
  type StallName,
  type StallSpec,
  stallNames,
} from "../../kit.ts";
import type { Emitter, Part, Spot } from "../../model.ts";
import { type Brush, mixedRole, type Role } from "../../texture.ts";
import { cornice, corniceHeight, setbackPaint, sunburst } from "./deco.ts";
import {
  anchored,
  box,
  filled,
  type Paint,
  painted,
  placed,
  sameSides,
  spriteOf,
  type TopPaint,
  topPainted,
} from "./shapes.ts";
import type { SketchStyle } from "./style.ts";

const jarsPerShelf = jarsPerStall / 2;
const pier = 3;
const back = -12;
const front = 4;
const counter = { front: 11, height: 9 } as const;
const shelfPitch = 7;
const opening = { foot: counter.height, head: counter.height + 2 * shelfPitch } as const;
const awning = { foot: opening.head - 2, head: opening.head + 7, reach: 15 } as const;
const wallHeight = awning.head + 2;

export function market(style: SketchStyle, spec: MarketSpec): MarketConstruction {
  const stalls = spec.stalls.slice(0, stallNames.length);
  const bay = bayOf(stalls.length);
  const width = stalls.length * bay.width + (stalls.length + 1) * pier;
  const x0 = -Math.floor(width / 2);
  const x1 = x0 + width;
  const open = stalls.some((stall) => stall.standing === "open");
  const parts: Part[] = [hall(x0, x1), ...lantern(style, x0, x1, open)];
  const bayAt = (index: number): number => x0 + pier + index * (bay.width + pier);
  stalls.forEach((stall, index) => {
    parts.push(...stallParts(stall, index, bayAt(index), bay));
  });
  for (let index = 0; index <= stalls.length; index += 1) {
    parts.push(pierAt(x0 + index * (bay.width + pier)));
  }
  return {
    parts,
    reach: lanternTop,
    foot: { x0: x0 - 1, x1: x1 + 1, z0: back, z1: awning.reach },
    lights: stalls.flatMap((stall, index) => spill(stall, bayAt(index) + bay.width / 2)),
    shelves: stalls.map((_, index) => jarSpots(bayAt(index), bay)),
    roof: { x: Math.round((x0 + x1) / 2), y: lanternTop, z: front },
  };
}

// The light a stall throws on the road grows with what is on its shelves, so a glance at the
// street says how much of a plan is left. It stands inside the counter, so it falls on the road and
// leaves the cloth its own colour.
function spill({ jars, standing }: StallSpec, x: number): Emitter[] {
  if (standing !== "open" || jars === 0) return [];
  const share = jars / jarsPerStall;
  return [
    {
      x,
      y: 7,
      z: counter.front - 1,
      colour: "lamp",
      reach: 26 + 22 * share,
      strength: 0.3 + 0.55 * share,
    },
  ];
}

function jarSpots(x0: number, bay: Bay): Spot[] {
  const left = x0 + shelfInset(bay) + bay.jar / 2;
  return Array.from({ length: jarsPerStall }, (_, jar) => ({
    x: left + (jar % jarsPerShelf) * (bay.jar + 1),
    y: opening.foot + Math.floor(jar / jarsPerShelf) * shelfPitch + 3,
    z: front + 1,
  }));
}

function shelfInset(bay: Bay): number {
  return Math.floor((bay.width - (jarsPerShelf * (bay.jar + 1) - 1)) / 2);
}

interface Bay {
  readonly width: number;
  readonly jar: number;
}

function bayOf(stalls: number): Bay {
  return stalls >= stallNames.length ? { width: 14, jar: 2 } : { width: 20, jar: 3 };
}

function hall(x0: number, x1: number): Part {
  const ashlar: Paint = (brush, width, height) => {
    brush.rect(0, 0, width, height, "plaster");
    for (let y = 6; y < height - 4; y += 7) brush.rect(0, y, width, 1, "timber");
    for (let x = 5; x < width - 3; x += 8) brush.rect(x, 4, 1, height - 8, "slateDk");
    brush.rect(0, height - 3, width, 3, "stone");
    brush.rect(0, height - 3, width, 1, "trimLo");
  };
  return box(x0, x1, 0, wallHeight, back, front, {
    sides: sameSides(ashlar, "market-hall"),
    top: filled("timberDk"),
  });
}

const lanternRise = 7;
const lanternTop = wallHeight + corniceHeight + lanternRise + 14;

function lantern(style: SketchStyle, x0: number, x1: number, lit: boolean): Part[] {
  const roof = wallHeight + corniceHeight;
  const inset = Math.max(6, Math.round((x1 - x0) * 0.2));
  const glazed = sameSides(setbackPaint(lit, "lamp"), `market-lantern|${lit}`);
  const attic = box(x0 + inset, x1 - inset, roof, roof + lanternRise, back + 5, front - 2, {
    sides: glazed,
    top: filled("trimLo"),
  });
  const fan = sunburst(Math.round((x0 + x1) / 2), front, roof, 6, "x", false, "slate").map(
    (crown) => crown.part,
  );
  return [
    cornice(x0 - 1, x1 + 1, back - 1, front + 1, wallHeight, corniceHeight),
    attic,
    cornice(
      x0 + inset - 1,
      x1 - inset + 1,
      back + 4,
      front - 1,
      roof + lanternRise,
      2,
      undefined,
      true,
    ),
    ...(style.roof === "step" ? fan : []),
    placed(beacon(lit), Math.round((x0 + x1) / 2), roof + lanternRise + 2, -4),
  ];
}

function beacon(lit: boolean): SpriteArt {
  const glass: Role = lit ? "lamp" : "glass";
  return spriteOf([
    anchored(`market-beacon|${lit}`, -3, -12, 7, 12, (put) => {
      put(-2, -1, 5, 1, "trimLo");
      put(-1, -2, 3, 1, "trim");
      put(-3, -3, 7, 1, "trimHi");
      put(-2, -7, 5, 4, glass);
      if (lit) put(-1, -6, 2, 2, "lampHi");
      put(-3, -7, 1, 4, "trimLo");
      put(3, -7, 1, 4, "trimLo");
      put(-3, -8, 7, 1, "trimHi");
      put(-2, -9, 5, 1, "trim");
      put(-1, -10, 3, 1, "trimLo");
      put(0, -12, 1, 2, "trim");
    }),
  ]);
}

function pierAt(x: number): Part {
  const fluted: Paint = (brush, width, height) => {
    brush.rect(0, 0, width, height, "trimLo");
    if (width === pier) brush.rect(1, 0, 1, height, "trim");
    brush.rect(0, 0, width, 1, "trimHi");
    brush.rect(0, height - 2, width, 1, "ink");
    brush.rect(0, height - 1, width, 1, "trim");
  };
  return box(x, x + pier, 0, wallHeight, front, front + 2, {
    sides: sameSides(fluted, "market-pier"),
    top: filled("trim"),
  });
}

function stallParts(stall: StallSpec, index: number, x0: number, bay: Bay): Part[] {
  const x1 = x0 + bay.width;
  const cloth = cloths[index % cloths.length] ?? cloths[0];
  const name = stallNames[index] ?? stallNames[0];
  return [
    shelves(stall, x0, x1, bay, name),
    counterOf(stall, x0, x1, cloth, name),
    ...(stall.standing === "closed" ? rolled(x0, x1, cloth, name) : spread(x0, x1, cloth, name)),
  ];
}

interface Cloth {
  readonly deep: Role;
  readonly mid: Role;
  readonly pale: Role;
}

const pale = mixedRole("chalk", "slate", 0.3);

const cloths: readonly [Cloth, ...Cloth[]] = [
  { mid: mixedRole("err", "ink", 0.46), deep: mixedRole("err", "ink", 0.66), pale },
  { mid: mixedRole("leaf", "ink", 0.18), deep: "leafLo", pale },
  { mid: "slate", deep: "slateDk", pale },
];

function shelves(stall: StallSpec, x0: number, x1: number, bay: Bay, name: StallName): Part {
  const { jars, standing } = stall;
  const key = `market-shelves|${name}|${bay.jar}|${standing}|${jars}`;
  const paint: Paint = (brush, width, height) => {
    brush.mark(name, 0, 0, width, height);
    if (standing === "closed") {
      boarded(brush, width, height);
      return;
    }
    brush.rect(0, 0, width, height, "timberDk");
    brush.rect(0, 0, width, 1, "ink");
    const step = bay.jar + 1;
    const left = shelfInset(bay);
    for (let jar = 0; jar < jarsPerStall; jar += 1) {
      const row = Math.floor(jar / jarsPerShelf);
      const foot = height - row * shelfPitch;
      drawJar(brush, left + (jar % jarsPerShelf) * step, foot, bay.jar, jar < jars);
    }
    brush.rect(0, height - shelfPitch - 1, width, 1, "wood");
    if (standing === "out") shutter(brush, width, shelfPitch + 1);
  };
  return box(x0, x1, opening.foot, opening.head, front, front + 1, {
    sides: (side, width, height) =>
      side === "pz" ? painted(key, width, height, paint) : filled("timberDk"),
    top: filled("timberDk"),
  });
}

function drawJar(brush: Brush, x: number, foot: number, width: number, full: boolean): void {
  const top = foot - 5;
  brush.rect(x, top, width, 5, full ? "lamp" : "glass");
  brush.rect(x, top, width, 1, full ? "trim" : "trimLo");
  if (width < 3) {
    brush.rect(x, foot - 1, width, 1, full ? mixedRole("lamp", "wood", 0.5) : "glint");
    return;
  }
  if (full) {
    brush.rect(x + 1, top + 1, 1, 2, "lampHi");
    brush.rect(x + 2, top + 2, 1, 3, mixedRole("lamp", "wood", 0.42));
  } else {
    brush.rect(x, top + 1, 1, 4, "glint");
    brush.rect(x, foot - 1, width, 1, "glint");
  }
}

function shutter(brush: Brush, width: number, height: number): void {
  for (let y = 0; y < height; y += 1) {
    brush.rect(0, y, width, 1, y % 2 === 0 ? "slate" : "slateDk");
  }
  brush.rect(0, height - 1, width, 1, "trim");
  brush.rect(Math.floor(width / 2) - 1, height - 1, 3, 1, "trimHi");
}

function boarded(brush: Brush, width: number, height: number): void {
  brush.rect(0, 0, width, height, "timber");
  for (let x = 0; x < width; x += 4) brush.rect(x, 0, 1, height, "timberDk");
  brush.rect(0, 0, width, 1, "ink");
  brush.rect(0, Math.floor(height / 2), width, 1, "trimLo");
  brush.rect(Math.floor(width / 2) - 1, Math.floor(height / 2) - 1, 3, 3, "trimLo");
  brush.rect(Math.floor(width / 2), Math.floor(height / 2), 1, 1, "ink");
}

function counterOf(stall: StallSpec, x0: number, x1: number, cloth: Cloth, name: StallName): Part {
  const closed = stall.standing === "closed";
  const paint: Paint = (brush, width, height) => {
    brush.mark(name, 0, 0, width, height);
    brush.rect(0, 0, width, height, "stone");
    brush.rect(0, 0, width, 1, "trimHi");
    brush.rect(0, 1, width, 1, "ink");
    for (let x = 1; x < width - 1; x += 3)
      brush.rect(x, 3, 2, height - 5, closed ? "slateDk" : cloth.mid);
    brush.rect(0, height - 1, width, 1, "timberDk");
  };
  return box(x0, x1, 0, counter.height, front, counter.front, {
    sides: sameSides(paint, `market-counter|${name}|${closed}`),
    top: topPainted("market-counter", x1 - x0, counter.front - front, (brush, across, deep) => {
      brush.rect(0, 0, across, deep, "wood");
      brush.rect(0, deep - 2, across, 2, "woodHi");
    }),
  });
}

function spread(x0: number, x1: number, cloth: Cloth, name: StallName): Part[] {
  const folds = [
    { y0: awning.head - 2, z1: front + 4 },
    { y0: awning.head - 4, z1: front + 7 },
    { y0: awning.head - 6, z1: front + 9 },
    { y0: awning.foot, z1: awning.reach },
  ] as const;
  return folds.map(({ y0, z1 }, fold) => {
    const hem = fold === folds.length - 1;
    const y1 = fold === 0 ? awning.head : (folds[fold - 1]?.y0 ?? awning.head);
    return box(x0 - 1, x1 + 1, y0, y1, front + 1, z1, {
      sides: (side, width, height) =>
        side === "pz" || side === "nz"
          ? painted(`market-awning|${name}|${hem}`, width, height, striped(cloth, hem, name))
          : filled(cloth.deep),
      top: topPainted(
        `market-awning|${name}`,
        x1 - x0 + 2,
        z1 - front - 1,
        stripedTop(cloth, name),
      ),
    });
  });
}

function stripedTop(cloth: Cloth, name: StallName): TopPaint {
  return (brush, across, deep) => {
    brush.mark(name, 0, 0, across, deep);
    for (let x = 0; x < across; x += 1) {
      brush.rect(x, 0, 1, deep, stripeAt(x) ? cloth.pale : cloth.mid);
    }
  };
}

function rolled(x0: number, x1: number, cloth: Cloth, name: StallName): Part[] {
  const paint: Paint = (brush, width, height) => {
    brush.mark(name, 0, 0, width, height);
    brush.rect(0, 0, width, height, cloth.deep);
    brush.rect(0, 0, width, 1, cloth.mid);
    for (let x = 4; x < width; x += 6) brush.rect(x, 0, 1, height, "trimLo");
  };
  return [
    box(x0 - 1, x1 + 1, awning.head - 3, awning.head, front + 1, front + 4, {
      sides: (side, width, height) =>
        side === "pz" ? painted(`market-rolled|${name}`, width, height, paint) : filled(cloth.deep),
      top: filled(cloth.deep),
    }),
  ];
}

const stripe = 3;

function stripeAt(x: number): boolean {
  return Math.floor((x + 1) / stripe) % 2 === 1;
}

function striped(cloth: Cloth, hem: boolean, name: StallName): Paint {
  return (brush, width, height) => {
    brush.mark(name, 0, 0, width, height);
    for (let x = 0; x < width; x += 1) {
      const pale = stripeAt(x);
      brush.rect(x, 0, 1, height, pale ? cloth.pale : cloth.mid);
      if (!hem) continue;
      brush.rect(x, height - 2, 1, 1, pale ? cloth.pale : cloth.deep);
      const middle = (x + 1) % stripe === 1;
      if (middle)
        brush.rect(x, height - 1, 1, 1, pale ? mixedRole("chalk", "slate", 0.5) : cloth.deep);
      else brush.erase(x, height - 1, 1, 1);
    }
  };
}
