import type { PoseName } from "../pose/skin.ts";
import { facesAway, facesLeft, facesRight } from "./facing.ts";
import {
  aspects,
  type FigureArt,
  type FigureName,
  figureArt,
  figureDensity,
  figureNames,
  front,
} from "./figure-art.ts";
import { turnLegend } from "./figure-legend.ts";
import { figureTurns } from "./figure-turns.ts";
import type { Part, Sprite } from "./model.ts";
import { poseSprite } from "./poses.ts";
import type { ToolTier } from "./scene.ts";
import { mannerOf, type Temperament } from "./temperament.ts";
import {
  type IndexedTexture,
  mirrored,
  paintTexture,
  roleAt,
  textureFromRows,
  textureMemo,
} from "./texture.ts";
import { toolArts, toolHeight, toolLegend, toolWidth } from "./tools.ts";

export { type FigureArt, type FigureName, figureNames };

export type Doing = "work" | "porch" | "walk" | "wait" | "nap" | "idle" | "blocked" | "sit";

export interface Bearing {
  readonly pose?: PoseName | undefined;
  readonly tool?: ToolTier | undefined;
  readonly medal?: boolean | undefined;
  readonly temperament?: Temperament | undefined;
}

export interface Bearings {
  readonly tools?: Readonly<Record<string, ToolTier>> | undefined;
  readonly medals?: Readonly<Record<string, boolean>> | undefined;
  readonly temperaments?: Readonly<Record<string, Temperament>> | undefined;
}

export interface Critter {
  readonly pose: PoseName | undefined;
  readonly figure: FigureArt;
  readonly doing: Doing;
  readonly order: number;
  readonly tool: ToolTier;
  readonly medal: boolean;
  readonly temperament: Temperament | undefined;
}

export const figureArts = Object.fromEntries(
  figureNames.map((name) => [name, figureArt(name, figureTurns[name] ?? [])]),
) as Readonly<Record<FigureName, FigureArt>>;

export function figureFor(skin: string | undefined, seed = 0): FigureArt {
  const own = skin === undefined ? undefined : ownEntry(figureArts, skin);
  return own ?? figureArts[figureNames[(seed >>> 0) % figureNames.length] ?? "cairn"];
}

export function bearingOf(held: Bearings, slug: string): Bearing {
  return {
    tool: held.tools?.[slug],
    medal: held.medals?.[slug],
    temperament: held.temperaments?.[slug],
  };
}

export function critterParts(
  figure: FigureArt,
  doing: Doing,
  order: number,
  bearing: Bearing = {},
): Part[] {
  const critter: Critter = {
    figure,
    pose: bearing.pose ?? poses[doing],
    doing,
    order,
    tool: bearing.tool ?? 0,
    medal: bearing.medal === true,
    temperament: bearing.temperament,
  };
  return partsSeen({ critter, seen: new Map() }, front);
}

const poses: Partial<Record<Doing, PoseName>> = {
  work: "work",
  porch: "wait",
  walk: "carry",
  wait: "wait",
  nap: "nap",
  blocked: "blocked",
  sit: "sit",
};

export function seenFrom(parts: readonly Part[], aspect: number, pose?: PoseName): readonly Part[] {
  const drawn = drawings.get(parts);
  return drawn === undefined ? parts : partsSeen(drawn, aspect, pose);
}

export function critterOf(parts: readonly Part[]): Critter | undefined {
  return drawings.get(parts)?.critter;
}

export function bobAt(doing: Doing, order: number, tick: number): number {
  if (doing === "nap" || doing === "sit" || tick === 0) return 0;
  return Math.floor((tick + phaseOf(order)) / breathOf(order)) % 2;
}

export function breathOf(order: number): number {
  return slowestBreath - (Math.abs(Math.floor(order)) % breaths);
}

export function phaseOf(order: number): number {
  return Math.floor(order / breaths) * 7 + order * 2;
}

export function sparkEvery(order: number): number {
  return quickestSpark + (Math.abs(Math.floor(order)) % sparks);
}

export const slowestBreath = 6;
export const breaths = 3;
export const quickestSpark = 6;
export const sparks = 4;
export const chestShare = 0.5;
export const crateSize = 5 * figureDensity;
export const handsBelow = 10 * figureDensity;
export const heldOver = 2 * figureDensity;

interface Drawing {
  readonly critter: Critter;
  readonly seen: Map<string, Part[]>;
}

const drawings = new WeakMap<readonly Part[], Drawing>();

function partsSeen(drawing: Drawing, aspect: number, pose = drawing.critter.pose): Part[] {
  const key = `${aspect}|${pose}`;
  const known = drawing.seen.get(key);
  if (known !== undefined) return known;
  const { critter } = drawing;
  const posed =
    pose && !facesAway(aspect)
      ? poseSprite(critter.figure.name as FigureName, pose, facesRight(aspect))
      : undefined;
  const sprite = posed ? worn(posed, critter, aspect) : body(critter, aspect);
  const parts: Part[] = [{ sprite }];
  if (critter.doing === "porch" || critter.doing === "blocked") {
    const mark = glyph(critter.figure, critter.doing, critter.order, aspect);
    parts.push({ sprite: { ...mark, top: Math.min(mark.top, sprite.top - 18) } });
  }
  if (critter.doing === "work" && (!posed || critter.tool > 0)) {
    parts.push({ sprite: tool(critter, aspect) }, { sprite: spark(critter, aspect) });
  }
  drawing.seen.set(key, parts);
  drawings.set(parts, drawing);
  return parts;
}

function worn(sprite: Sprite, { figure, medal }: Critter, aspect: number): Sprite {
  if (!medal) return sprite;
  return {
    ...sprite,
    frames: sprite.frames.map((art) =>
      memo(`medal|${art.key}|${aspect}`, () =>
        paintBody(
          figure,
          art,
          "idle",
          0,
          {
            left: -(art.width >> 1),
            top: 1 - art.height - figure.hover * figureDensity,
            width: art.width,
            height: art.height,
          },
          aspect,
          true,
        ),
      ),
    ),
  };
}

const memo = textureMemo(2048);

function artOf(figure: FigureArt, aspect: number): IndexedTexture {
  const rows = figure.turns[aspect % aspects.length] ?? figure.rows;
  return memo(`figure|${figure.name}|${aspect}`, () =>
    textureFromRows(rows, turnLegend(figure.name)),
  );
}

interface Frame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

function body(critter: Critter, aspect: number): Sprite {
  const { figure, doing, medal } = critter;
  const art = artOf(figure, aspect);
  const frame = frameAround(figure, art, doing, aspect);
  const still = doing === "nap" || doing === "sit" || doing === "idle" || doing === "wait";
  const frames = (still ? [0] : [0, 1]).map((bob) =>
    memo(`body|${figure.name}|${aspect}|${doing}|${bob}|${medal}`, () =>
      paintBody(figure, art, doing, bob, frame, aspect, medal),
    ),
  );
  return {
    x: 0,
    y: 0,
    z: 0,
    frames,
    left: frame.left - (art.width % 2) / 2,
    top: frame.top,
    ...(still ? { sequence: [], phase: 0 } : breathing(critter)),
    rest: still ? undefined : 0,
  };
}

function breathing({ doing, order, temperament }: Critter): Pick<Sprite, "sequence" | "phase"> {
  const own = mannerOf(temperament).breath;
  if (own !== undefined) return { sequence: own(breathOf(order)), phase: phaseOf(order) };
  return {
    sequence: Array.from({ length: cycleOf(order) }, (_, tick) =>
      bobAt(doing, order, tick + cycleOf(order)),
    ),
    phase: 0,
  };
}

function frameAround(figure: FigureArt, art: IndexedTexture, doing: Doing, aspect: number): Frame {
  const half = art.width >> 1;
  const crate = doing === "walk" ? crateLeft(art, aspect) : 0;
  const left = Math.min(-half, crate);
  const right = Math.max(art.width - half, doing === "walk" ? crate + crateSize : 0);
  const lift = doing === "nap" ? 24 : doing === "idle" || doing === "sit" ? 0 : 1;
  const top = 1 - art.height - figure.hover * figureDensity - lift;
  return { left, top, width: right - left, height: 1 - top };
}

function paintBody(
  figure: FigureArt,
  art: IndexedTexture,
  doing: Doing,
  bob: number,
  frame: Frame,
  aspect: number,
  medal: boolean,
): IndexedTexture {
  if (!medal && (doing === "sit" || doing === "idle")) return art;
  const hover = figure.hover * figureDensity;
  const ox = -(art.width >> 1);
  const oy = 1 - art.height - hover - bob - (doing === "nap" ? 8 : 0);
  return paintTexture(frame.width, frame.height, (brush) => {
    const put = (x: number, y: number, w: number, h: number, role: string): void =>
      brush.rect(x - frame.left, y - frame.top, w, h, role);
    const crate = (): void => {
      const cx = crateLeft(art, aspect);
      const cy = -crateSize - 2 - hover - bob;
      put(cx, cy, crateSize, crateSize, "wood");
      put(cx, cy, crateSize, 1, "woodHi");
      put(cx, cy + crateSize - 1, crateSize, 1, "woodDk");
    };
    if (doing === "nap") {
      put(ox, -12, art.width, 6, "ink");
      put(ox, -10, art.width, 2, "woodHi");
      for (const x of [ox + 2, ox + art.width - 8]) {
        put(x, -8, 6, 8, "ink");
        put(x + 2, -8, 2, 6, "trimLo");
        put(x, -16, 6, 4, "wood");
        put(x, -16, 6, 2, "woodHi");
      }
    } else if (hover > 0) put(-6, -2, 12, 2, "grassLo");
    if (doing === "walk" && facesAway(aspect)) crate();
    for (let y = 0; y < art.height; y += 1) {
      for (let x = 0; x < art.width; x += 1) {
        const role = roleAt(art, x, y);
        if (role !== undefined) put(ox + x, oy + y, 1, 1, role);
      }
    }
    const chest = medal ? chestOf(art, aspect) : undefined;
    if (chest !== undefined) {
      put(ox + chest.column, oy + chest.row - 1, 1, 1, "err");
      put(ox + chest.column, oy + chest.row, 2, 2, "gold");
      put(ox + chest.column, oy + chest.row, 1, 1, "goldHi");
      put(ox + chest.column + 1, oy + chest.row + 1, 1, 1, "goldDk");
    }
    if (doing === "nap") {
      put(6, oy - 8, 6, 2, "chalk");
      put(8, oy - 6, 2, 2, "chalk");
      put(6, oy - 4, 6, 2, "chalk");
      put(14, oy - 16, 4, 2, "chalk");
      put(14, oy - 14, 4, 2, "chalk");
    }
    if (doing === "walk" && !facesAway(aspect)) crate();
  });
}

function crateLeft(art: IndexedTexture, aspect: number): number {
  if (aspect === front) return -(crateSize >> 1);
  const held = handsOf(art);
  return facesLeft(aspect) ? held.left - crateSize + heldOver : held.right - heldOver;
}

interface Hands {
  readonly left: number;
  readonly right: number;
}

function handsOf(art: IndexedTexture): Hands {
  const columns: number[] = [];
  for (let row = Math.max(0, art.height - handsBelow); row < art.height; row += 1) {
    for (let column = 0; column < art.width; column += 1) {
      if (roleAt(art, column, row) !== undefined) columns.push(column);
    }
  }
  const half = art.width >> 1;
  return { left: Math.min(...columns) - half, right: Math.max(...columns) + 1 - half };
}

interface Chest {
  readonly column: number;
  readonly row: number;
}

function chestOf(art: IndexedTexture, aspect: number): Chest | undefined {
  if (facesAway(aspect)) return undefined;
  const lean = facesLeft(aspect) ? -1 : facesRight(aspect) ? 1 : 0;
  const reach = aspect % 2 === 0 ? 1 : 0.5;
  const middle = (art.width >> 1) - 1;
  const chestRow = Math.round(art.height * chestShare);
  const rows = Array.from({ length: art.height }, (_, row) => row).sort(
    (a, b) => Math.abs(a - chestRow) - Math.abs(b - chestRow),
  );
  for (const row of rows) {
    const columns = Array.from({ length: art.width }, (_, column) => column).filter((column) =>
      fleshAt(art, column, row),
    );
    const edge = lean < 0 ? columns[0] : columns[columns.length - 1];
    if (edge === undefined) continue;
    const wanted = Math.round(middle + (edge - middle) * Math.abs(lean) * reach);
    const nearest = columns.reduce((best, column) =>
      Math.abs(column - wanted) < Math.abs(best - wanted) ? column : best,
    );
    return { column: nearest, row };
  }
  return undefined;
}

function fleshAt(art: IndexedTexture, column: number, row: number): boolean {
  return [
    [0, -1],
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].every(([dx = 0, dy = 0]) => {
    const role = roleAt(art, column + dx, row + dy);
    return role !== undefined && role !== "coat.o";
  });
}

function glyph(
  figure: FigureArt,
  doing: "porch" | "blocked",
  order: number,
  aspect: number,
): Sprite {
  const art = artOf(figure, aspect);
  // The asking mark stands on a plate one cell wider all round.
  const pad = doing === "porch" ? 1 : 0;
  const top = 1 - art.height - (figure.hover + 9) * figureDensity - 2 * pad;
  const frames = [0, 1, 2].map((lift) =>
    memo(`glyph|${doing}|${lift}`, () =>
      paintTexture(10 + 4 * pad, 14 + 4 * pad, (brush) => {
        const put = (x: number, y: number, role: string): void =>
          brush.rect((x + 2 + pad) * 2, (y + 2 + pad - lift) * 2, 2, 2, role);
        const marks =
          doing === "porch"
            ? [
                [0, 0],
                [-1, 1],
                [0, 1],
                [1, 1],
                [-2, 2],
                [-1, 2],
                [0, 2],
                [1, 2],
                [2, 2],
                [-1, 3],
                [0, 3],
                [1, 3],
                [0, 4],
              ]
            : [
                [-2, 0],
                [2, 0],
                [-1, 1],
                [1, 1],
                [0, 2],
                [-1, 3],
                [1, 3],
                [-2, 4],
                [2, 4],
              ];
        if (pad) {
          const marked = new Set(marks.map(([x = 0, y = 0]) => `${x},${y}`));
          for (const [x = 0, y = 0] of marks)
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++)
                if (!marked.has(`${x + dx},${y + dy}`)) put(x + dx, y + dy, "asksPlate");
        }
        for (const [x = 0, y = 0] of marks) put(x, y, doing === "porch" ? "asks" : "err");
      }),
    ),
  );
  const liftAt = (tick: number): number =>
    bobAt("work", order, tick) + (Math.floor((tick + order) / breathOf(order)) % 2);
  return {
    x: 0,
    y: 0,
    z: 0,
    frames,
    left: -5 - 2 * pad,
    top,
    sequence: Array.from({ length: cycleOf(order) }, (_, tick) => liftAt(tick + cycleOf(order))),
    phase: 0,
    rest: Math.floor(order / breathOf(order)) % 2,
  };
}

function tool({ figure, order, tool: tier }: Critter, aspect: number): Sprite {
  const side = workSide(aspect);
  const art = toolArts[figure.name as FigureName] ?? toolArts.folio;
  const frames = ([art.raised, art.struck] as const).map((rows, swing) =>
    memo(`tool|${figure.name}|${tier}|${side}|${swing}`, () => {
      const drawn = textureFromRows(
        rows.flatMap((row) => {
          const wide = [...row].map((glyph) => glyph.repeat(figureDensity)).join("");
          return [wide, wide];
        }),
        toolLegend(tier),
      );
      return side < 0 ? drawn : mirrored(drawn);
    }),
  );
  return {
    x: 0,
    y: 0,
    z: 0,
    frames,
    left: toolLeft(figure, aspect),
    top: -(toolHeight + 2 + figure.hover) * figureDensity,
    sequence: striking(order),
    phase: 0,
    rest: 0,
  };
}

function spark({ figure, order }: Critter, aspect: number): Sprite {
  const side = workSide(aspect);
  const frames = [false, true].map((on) =>
    memo(`spark|${side}|${on}`, () => {
      const lit = paintTexture(8, 8, (brush) => {
        if (!on) return;
        brush.rect(4, 4, 4, 4, "lampHi");
        brush.rect(0, 0, 2, 2, "lamp");
      });
      return side < 0 ? lit : mirrored(lit);
    }),
  );
  return {
    x: 0,
    y: 0,
    z: 0,
    frames,
    left: toolLeft(figure, aspect) + (side < 0 ? -4 : toolWidth) * figureDensity,
    top: -(6 + figure.hover) * figureDensity,
    sequence: striking(order),
    phase: 0,
    rest: 0,
  };
}

function workSide(aspect: number): number {
  return facesRight(aspect) || aspect === backOn ? 1 : -1;
}

function toolLeft(figure: FigureArt, aspect: number): number {
  const art = artOf(figure, aspect);
  const held = handsOf(art);
  const left =
    workSide(aspect) < 0 ? held.left - toolWidth * figureDensity + heldOver : held.right - heldOver;
  return left - (art.width % 2) / 2;
}

function striking(order: number): number[] {
  return Array.from({ length: sparkEvery(order) }, (_, tick) =>
    (tick + order * 5) % sparkEvery(order) < 2 ? 1 : 0,
  );
}

const backOn = aspects.indexOf("back");

function cycleOf(order: number): number {
  return 2 * breathOf(order);
}

function ownEntry<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
