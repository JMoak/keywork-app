import type { FeedState } from "@keywork-app/protocol";
import {
  type Appearance,
  type ArtOffset,
  type BlockWorld,
  backdropKey,
  backdropOf,
  type Camera,
  castItems,
  type DrawList,
  deviceMatrix,
  type FacedStand,
  figureMatrix,
  figureRectsOf,
  firefliesOf,
  firstKit,
  forcedBlockPalette,
  forcedColourOf,
  frameIndex,
  glowAlpha,
  type IndexedTexture,
  type Kit,
  kits,
  onTheRim,
  outlined,
  paintOrder,
  type Quad,
  type Ring,
  rasterStep,
  rasterView,
  resolveBlockPalette,
  ringMask,
  type Silhouette,
  type SystemColour,
  type SystemColours,
  silhouetteOf,
  skyPixel,
  squareOn,
  stallNames,
  stopsBeside,
  townExtent,
  townMargin,
  townWhole,
  viewOf,
} from "../../habitat/src/block/index.ts";
import { framedIn } from "../../ui/src/panes/stead/framing.ts";
import { cellsOf, markToward, pixelGlyphOf } from "../../ui/src/small-stead/mark-art.ts";

export interface Stage {
  residentKeys: ReadonlyMap<string, string>;
  /** The plan each of the market's stalls sells for, by its place among the gauges. */
  stalls?: readonly (number | undefined)[] | undefined;
  forced?: SystemColours | undefined;
  width: number;
  height: number;
  room: number;
  skyWidth: number;
  skyHeight: number;
}

/** How much of the hanging foundation a town seen from above may lose to stand a scale larger. */
const foundationToSpare = 12;

/**
 * The town at the largest whole scale at which it stands whole in its pane, down to two pixels a
 * unit. One that does not fit even then keeps in view what `drawList` is told to look at, and runs
 * out of the pane no further than it reaches.
 */
export function townView(town: BlockWorld, camera: Camera, stage: Stage) {
  const { eye } = camera;
  const { width, room, skyWidth, skyHeight } = stage;
  const lens = { orbit: true };
  let extent = townExtent(town, eye, lens);
  let seen: Silhouette | undefined;
  if (eye > 0) {
    const { above, below } = silhouetteOf(town, camera);
    seen = { above, below: below - foundationToSpare };
    // A turning town keeps one scale from stop to stop, the smaller of the two: it steps back
    // before it turns and forward once it stands, and never changes its size on the way.
    const tall = Math.max(
      ...stopsBeside(camera).map((stop) => {
        const at = silhouetteOf(town, stop);
        return at.above + at.below - foundationToSpare;
      }),
    );
    extent = { ...extent, tall, height: tall + townMargin };
  }
  const fit = framedIn(
    { x: 0, y: 0, width, height: room },
    false,
    townWhole,
  )({
    width: skyWidth,
    height: skyHeight,
    dpr: 1,
    extent,
  });
  if (seen) {
    // What the pane has to spare goes to the foot of the foundation, then to the market.
    const all = silhouetteOf(town, camera, true);
    let spare = Math.max(0, room / fit.scale - extent.tall);
    const more = (wish: number) => {
      const given = Math.min(Math.max(0, wish), spare);
      spare -= given;
      return given;
    };
    const below = seen.below + more(foundationToSpare);
    seen = { above: seen.above + more(all.above - seen.above), below };
    seen = { above: seen.above, below: below + more(all.below - below) };
  }
  return viewOf(town, skyWidth, skyHeight, eye, {
    ...lens,
    seen,
    slab: fit.slab,
    scale: fit.scale,
    step: rasterStep(fit.scale, width, stage.height),
    pan: fit.pan,
    offset: fit.offset,
    spare: {
      x: Math.max(0, width / fit.scale - extent.width),
      y: Math.max(0, room / fit.scale - extent.height),
    },
  });
}

// By day the window stands on the town's own pale ground, so the town, the conversation and the
// feed share one ground; every kit draws day on the same one.
export function windowDayGround(): string {
  const ground = firstKit.colours.day.ground;
  if (kits.some((kit) => kit.colours.day.ground !== ground))
    throw new Error("The kits no longer share one day ground");
  return ground;
}

// A creature past the edge of a cropped town, marked at that edge with its newest item's state.
export interface EdgeMark {
  readonly state: FeedState;
  readonly edge: "left" | "right";
  // The middle of the creature's body, in art units down the pane.
  readonly at: number;
}

// The edge marks of a drawn town: one for each creature with work on the feed that stands past
// the left or right edge of the pane, `width` device pixels from the sky's left, as the small
// stead marks them.
export function edgeMarksOf(
  list: DrawList,
  states: ReadonlyMap<string, FeedState>,
  width: number,
): readonly EdgeMark[] {
  const across = width / list.view.scale;
  const marks: EdgeMark[] = [];
  for (const [creature, rect] of figureRectsOf(list, "body")) {
    const state = states.get(creature);
    if (state === undefined) continue;
    const edge = rect.x + rect.width <= 0 ? "left" : rect.x >= across ? "right" : undefined;
    if (edge) marks.push({ state, edge, at: rect.y + rect.height / 2 });
  }
  return marks.sort((a, b) => a.at - b.at);
}

interface Patch {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly role: string;
}

const glyphSize = 9;
const toward = { width: 4, height: 7 };
const markWide = 1 + glyphSize + 1 + toward.width + 1 + 1;
const markTall = 1 + glyphSize + 1;

// The edge marks as cells of the town's own pixel: a plate of the kit's ink edged in the state's
// tone, the state's pixel glyph from the shared mark art, and the pointer toward the creature.
export function edgeMarkPatches(
  marks: readonly EdgeMark[],
  width: number,
  height: number,
  scale: number,
  forced: boolean,
): Patch[] {
  const cell = Math.max(1, Math.round(scale));
  // The same dark plate the town's own needs-you mark stands on; the canvas under forced colours.
  const plate = "asksPlate";
  const pointer = cellsOf(markToward, 6, 10);
  const patches: Patch[] = [];
  const lowest = { left: Number.NEGATIVE_INFINITY, right: Number.NEGATIVE_INFINITY };
  for (const mark of marks) {
    const tone = toneOf(mark.state, forced);
    const glyph = pixelGlyphOf(mark.state);
    const fill = cellsOf(glyph.fill, glyphSize, glyphSize);
    const cuts = new Set((glyph.cuts ?? []).map(([x, y]) => y * glyphSize + x));
    const wide = markWide * cell;
    const tall = markTall * cell;
    const left = mark.edge === "left" ? cell : width - wide - cell;
    const wanted = Math.round(mark.at * scale - tall / 2);
    const top = Math.min(height - tall - cell, Math.max(cell, wanted, lowest[mark.edge] + cell));
    lowest[mark.edge] = top + tall;
    const put = (column: number, row: number, w: number, h: number, role: string) => {
      const x = mark.edge === "left" ? markWide - column - w : column;
      patches.push({ x: left + x * cell, y: top + row * cell, w: w * cell, h: h * cell, role });
    };
    // The plate stands in for the glyph's own ground.
    put(0, 0, markWide, markTall, tone);
    put(1, 1, markWide - 2, markTall - 2, plate);
    for (let row = 0; row < glyphSize; row++) {
      for (let column = 0; column < glyphSize; column++) {
        const at = row * glyphSize + column;
        if (fill[at] && !cuts.has(at)) put(1 + column, 1 + row, 1, 1, tone);
      }
    }
    const towardLeft = 1 + glyphSize + 1;
    const towardTop = 1 + Math.floor((glyphSize - toward.height) / 2);
    for (let row = 0; row < toward.height; row++) {
      for (let column = 0; column < toward.width; column++) {
        const source =
          Math.floor(((row + 0.5) * 10) / toward.height) * 6 +
          Math.floor(((column + 0.5) * 6) / toward.width);
        if (pointer[source]) put(towardLeft + column, towardTop + row, 1, 1, tone);
      }
    }
  }
  return patches;
}

function toneOf(state: FeedState, forced: boolean): string {
  if (state === "needs-you") return "asks";
  if (forced) return "ink";
  switch (state) {
    case "stopped":
      return "err";
    case "delivered":
      return "leafHi";
    case "earned":
      return "gold";
    default:
      return "paper";
  }
}

const buffer = Buffer.allocUnsafe(3 * 1024 * 1024);

/** What a packed picture held, so the next one can say only where it differs. */
export interface PictureRecord {
  /** The picture's size, its background and its sky: a change to any of them redraws it all. */
  readonly head: string;
  /** Each face in paint order, then the lights and edge marks over them. */
  readonly faces: readonly Piece[];
  readonly flats: readonly Piece[];
  readonly arrival: boolean;
  readonly width: number;
  readonly height: number;
}

/** One thing drawn: everything that decides its pixels, and the pixels it can touch. */
interface Piece {
  readonly sig: string;
  readonly box: Box;
}

/** Left, top, right and bottom, in the picture's pixels; right and bottom are outside. */
type Box = readonly [number, number, number, number];

export interface Packed {
  readonly hex: string;
  readonly record: PictureRecord;
}

/** The picture the window last showed, by its request's serial. */
export interface Since {
  readonly serial: number;
  readonly record: PictureRecord;
}

export function packPicture(
  list: DrawList,
  kit: Kit,
  appearance: Appearance,
  tick: number,
  mode: number,
  stage: Stage,
  due = 0,
  arrival?: { id: number; ring: Ring; elapsed: number },
  marks: readonly EdgeMark[] = [],
  figure?: FigureQuads,
) {
  return packTown(list, kit, appearance, tick, mode, stage, due, arrival, marks, figure).hex;
}

// Above this share of the picture a change is sent whole.
const wholeShare = 0.6;
// Changed areas closer than this are sent as one.
const areaGap = 8;
// More areas than this are sent as their bounds.
const areaLimit = 12;

// A face of fewer texels than this is sent with all of them.
const smallFace = 2048;

/** Of a large face that stands square on, the rows of its texture that the changed areas reach. */
function rowsReached(
  areas: readonly Box[],
  [a, b, c, d, , y]: readonly number[],
  { height }: Quad,
  texture: IndexedTexture,
): readonly [from: number, to: number] | undefined {
  if (texture.indices.length < smallFace || b || c || !a || !d || d < 0) return undefined;
  if (height !== texture.height || y === undefined) return undefined;
  const row = (at: number) => Math.min(height, Math.max(0, (at - y) / d));
  const from = Math.floor(Math.min(...areas.map(([, top]) => row(top))));
  const to = Math.ceil(Math.max(...areas.map(([, , , bottom]) => row(bottom))));
  return to > from ? [from, to] : undefined;
}

/**
 * The picture packed for the shell. Given the one the window holds (`since`), and when only part
 * of it changed, it is sent as those parts: a header naming the areas and the held picture's
 * serial, then the picture with only what touches them (sky, faces' pixels, lights and marks); the
 * faces elsewhere keep their place and size and leave out their pixels, and a large face that they
 * reach into, as the street is, brings only the rows that they reach.
 */
export function packTown(
  list: DrawList,
  kit: Kit,
  appearance: Appearance,
  tick: number,
  mode: number,
  stage: Stage,
  due = 0,
  arrival?: { id: number; ring: Ring; elapsed: number },
  marks: readonly EdgeMark[] = [],
  figure?: FigureQuads,
  since?: Since,
): Packed {
  const step = list.view.step ?? 1;
  const width = Math.ceil(stage.width / step);
  const height = Math.ceil(stage.height / step);
  const view = rasterView(list.view);
  const { scale } = view;
  const palette = paletteOf(kit, appearance, stage.forced);
  const background = mode === 2 ? undefined : palette.background;
  const sky = skyOf(palette, view, list, mode, stage);
  const targets = new Map<number, string>();
  const ordered = paintOrder(list.quads);
  const faces = ordered.map((q) => {
    const matrix = deviceMatrix(q, scale, list.atRest);
    const hit = pick(q, stage, targets);
    const paint = outlined(q, palette) ? { texture: outlinedFace(q) } : q.paint;
    const texture = "texture" in paint ? paint.texture : undefined;
    const colours = coloursOf(palette, q, paint);
    const [a, b, c, d, x, y] = matrix;
    const xs = [x, x + a * q.width, x + c * q.height, x + a * q.width + c * q.height];
    const ys = [y, y + b * q.width, y + d * q.height, y + b * q.width + d * q.height];
    const box: Box = [
      Math.floor(Math.min(...xs)) - 1,
      Math.floor(Math.min(...ys)) - 1,
      Math.ceil(Math.max(...xs)) + 1,
      Math.ceil(Math.max(...ys)) + 1,
    ];
    const sig = `${matrix.join(",")},${q.width},${q.height},${hit},${texture?.key ?? ""},${colours.join(",")}`;
    return { q, matrix, hit, texture, colours, piece: { sig, box } };
  });
  const lights = mode === 2 || palette.edge ? [] : firefliesOf(palette.colours, view, list, tick);
  const edges = mode === 0 ? edgeMarkPatches(marks, width, height, scale, !!stage.forced) : [];
  const s = skyPixel(view);
  const lit = lights.map((l) =>
    flat(l.x * s, l.y * s, s, s, palette.colourOf(l.role, undefined), l.alpha, false, s),
  );
  const marked = edges.map((e) =>
    flat(e.x, e.y, e.w, e.h, palette.colourOf(e.role, undefined), 1, false, s),
  );
  const record: PictureRecord = {
    head: [width, height, background, mode, JSON.stringify(stage.forced ?? null), sky.key].join(
      "|",
    ),
    faces: faces.map((face) => face.piece),
    flats: [
      ...lit.map((l) => ({ sig: `l${l.sig}`, box: l.box })),
      ...marked.map((e) => ({ sig: `e${e.sig}`, box: e.box })),
    ],
    arrival: !!arrival,
    width,
    height,
  };
  const areas =
    since && !arrival && !since.record.arrival && since.record.head === record.head
      ? changedAreas(since.record, record)
      : undefined;
  const keep = (box: Box) => !areas || areas.some((area) => overlaps(area, box));

  let cursor = 0;
  function byte(n: number) {
    cursor = buffer.writeUInt8(n, cursor);
  }
  function short(n: number) {
    cursor = buffer.writeUInt16LE(n, cursor);
  }
  function float(n: number) {
    cursor = buffer.writeFloatLE(n, cursor);
  }
  function color(hex: string | undefined) {
    cursor = buffer.writeUInt32LE(colourOfHex(hex), cursor);
  }
  function patch(p: Flat) {
    cursor = buffer.writeInt16LE(p.x, cursor);
    cursor = buffer.writeInt16LE(p.y, cursor);
    short(p.w);
    short(p.h);
    cursor = buffer.writeUInt32LE(p.colour, cursor);
    byte(p.alpha);
    byte(p.dither);
  }
  if (areas && since) {
    // A part picture: no width here, then the held picture's serial and the areas it redraws.
    short(0);
    cursor = buffer.writeUInt32LE(since.serial % 4_294_967_296, cursor);
    short(areas.length);
    for (const [left, top, right, bottom] of areas) {
      short(left);
      short(top);
      short(right - left);
      short(bottom - top);
    }
  }
  short(width);
  short(height);
  color(background);
  const shownSky = areas ? sky.patches.filter((p) => keep(p.box)) : sky.patches;
  short(shownSky.length);
  for (const p of shownSky) patch(p);

  const textures = new Map<string, number>();
  short(faces.length);
  for (const { q, matrix, hit, texture, colours, piece } of faces) {
    const [a, b, c, d, x, y] = matrix;
    float(a);
    float(b);
    float(c);
    float(d);
    float(x);
    float(y);
    float(q.width);
    float(q.height);
    byte(hit);
    const drawn = keep(piece.box);
    const rows = drawn && areas && texture && rowsReached(areas, matrix, q, texture);
    if (texture && !drawn) {
      // Outside every area: its size alone, which places its creature's mark.
      short(0xffff);
      short(texture.width);
      short(texture.height);
    } else if (texture && rows) {
      const [from, to] = rows;
      short(0xfffe);
      short(texture.width);
      short(texture.height);
      short(from);
      short(to - from);
      buffer.set(texture.indices.subarray(from * texture.width, to * texture.width), cursor);
      cursor += (to - from) * texture.width;
    } else if (texture) {
      const known = textures.get(texture.key);
      if (known === undefined) {
        short(1);
        textures.set(texture.key, 2 + textures.size);
        short(texture.width);
        short(texture.height);
        if (cursor + texture.indices.length > buffer.length) throw new Error("Town texture budget");
        buffer.set(texture.indices, cursor);
        cursor += texture.indices.length;
      } else short(known);
    } else short(0);
    if (!drawn) {
      byte(0);
      continue;
    }
    byte(colours.length);
    for (const colour of colours) color(colour);
  }
  const shownLights = areas ? lit.filter((l) => keep(l.box)) : lit;
  short(shownLights.length);
  for (const l of shownLights) patch(l);
  const shownEdges = areas ? marked.filter((e) => keep(e.box)) : marked;
  if (shownEdges.length) {
    // The edge marks, which the shell keeps whole where it softens the sky at the pane's edge.
    byte(0x45);
    short(shownEdges.length);
    for (const e of shownEdges) patch(e);
  }
  // The large creature is known by its key, also where the picture itself shows no creature.
  const whose = figure && stage.residentKeys.get(`r${figure.id - 1}`);
  if (figure && whose) targets.set(figure.id, whose);
  if (targets.size) {
    byte(0x4b);
    byte(targets.size);
    for (const [id, key] of targets) {
      byte(id);
      const length = Buffer.byteLength(key);
      if (!length || length > 64 || cursor + length + 1 > buffer.length)
        throw new Error("Invalid town resident key");
      byte(length);
      cursor += buffer.write(key, cursor, length, "utf8");
    }
  }
  const lines = new Map<string, number>();
  for (const { caption } of ordered) {
    if (!caption) continue;
    if (!lines.has(caption.line)) lines.set(caption.line, lines.size + 1);
    for (const area of caption.areas ?? []) {
      if (!lines.has(area.line)) lines.set(area.line, lines.size + 1);
    }
  }
  if (lines.size) {
    byte(0x54);
    short(lines.size);
    for (const line of lines.keys()) {
      const size = Buffer.byteLength(line);
      short(size);
      if (cursor + size > buffer.length) throw new Error("Town caption budget");
      cursor += buffer.write(line, cursor, size, "utf8");
    }
    for (const { caption } of ordered) {
      short(caption ? (lines.get(caption.line) ?? 0) : 0);
      if (!caption) continue;
      short(caption.areas?.length ?? 0);
      for (const area of caption.areas ?? []) {
        short(area.x);
        short(area.y);
        short(area.width);
        short(area.height);
        short(lines.get(area.line) ?? 0);
      }
    }
  }
  const portrait = figure && figurePicture(figure, palette);
  if (portrait) {
    // The open conversation's creature as the town draws it this frame, one entry a figure
    // pixel, for the creature block to paint at its own whole scale.
    byte(0x46);
    byte(portrait.id);
    cursor = buffer.writeInt16LE(portrait.foot[0], cursor);
    cursor = buffer.writeInt16LE(portrait.foot[1], cursor);
    short(portrait.width);
    short(portrait.height);
    // Its column: the foot stands this many figure pixels in, with as many beyond it.
    byte(portrait.reach);
    byte(portrait.colours.length);
    for (const colour of portrait.colours) cursor = buffer.writeUInt32LE(colour, cursor);
    if (cursor + portrait.indices.length > buffer.length) throw new Error("Town figure budget");
    buffer.set(portrait.indices, cursor);
    cursor += portrait.indices.length;
  }
  if (due) {
    // When the next frame is due, in milliseconds after this one's time.
    byte(0x4d);
    cursor = buffer.writeUInt32LE(Math.min(600_000, Math.max(1, Math.round(due))), cursor);
    if (arrival) {
      cursor = buffer.writeUInt32LE(arrival.id, cursor);
      short(scale);
      color(palette.colourOf("lampHi", undefined) ?? palette.background);
      byte(glowAlpha[2]);
      byte(glowAlpha[3]);
      const ring = ringMask(
        arrival.ring,
        arrival.elapsed,
        Math.ceil(width / scale),
        Math.ceil(height / scale),
      );
      for (let i = 0; i < ring.length; ) {
        const mark = ring[i] ?? 0;
        let run = 1;
        while (run < 64 && ring[i + run] === mark) run++;
        byte((mark << 6) | (run - 1));
        i += run;
      }
    }
  }
  return { hex: buffer.toString("hex", 0, cursor), record };
}

type Palette = ReturnType<typeof resolveBlockPalette>;

// The town's palettes, kept from frame to frame with the colours they have resolved.
const palettes = new WeakMap<Kit, Map<string, Palette>>();

function paletteOf(kit: Kit, appearance: Appearance, forced: Stage["forced"]): Palette {
  let known = palettes.get(kit);
  if (!known) {
    known = new Map();
    palettes.set(kit, known);
  }
  const key = `${appearance}|${JSON.stringify(forced ?? null)}`;
  const found = known.get(key);
  if (found) return found;
  const palette = forced
    ? forcedBlockPalette(kit, appearance, forced)
    : resolveBlockPalette(kit, appearance);
  if (known.size >= 16) known.clear();
  known.set(key, palette);
  return palette;
}

// A face's colours by its paint and light: a town's faces share a few hundred between them.
const faceColours = new WeakMap<Palette, Map<string, readonly (string | undefined)[]>>();

function coloursOf(palette: Palette, q: Quad, paint: Quad["paint"]) {
  let known = faceColours.get(palette);
  if (!known) {
    known = new Map();
    faceColours.set(palette, known);
  }
  const named = "texture" in paint ? paint.texture.key : `=${paint.fill}`;
  const key = `${named}|${q.ramp ?? ""}|${q.light ?? ""}|${q.fog}|${q.haze}`;
  const found = known.get(key);
  if (found) return found;
  const roles = "texture" in paint ? paint.texture.roles : [paint.fill];
  const colours = roles.map((role) => palette.colourOf(role, q.ramp, q.light, q.fog, q.haze));
  if (known.size >= 4096) known.clear();
  known.set(key, colours);
  return colours;
}

/** A flat patch as the packet carries it. */
interface Flat {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly colour: number;
  readonly alpha: number;
  readonly dither: number;
  readonly sig: string;
  readonly box: Box;
}

function flat(
  x: number,
  y: number,
  w: number,
  h: number,
  hex: string | undefined,
  alpha: number,
  dither: boolean,
  pixel: number,
  odd = false,
): Flat {
  const p = {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w),
    h: Math.round(h),
    colour: colourOfHex(hex),
    alpha: Math.round(alpha * 255),
    // A checker's byte: the sky pixel's size, and the top bit when the rect's first cell is left
    // out (`checkerPaints`).
    dither: dither ? pixel | (odd ? 0x80 : 0) : 0,
  };
  return {
    ...p,
    sig: `${p.x},${p.y},${p.w},${p.h},${p.colour},${p.alpha},${p.dither}`,
    box: [p.x, p.y, p.x + p.w, p.y + p.h],
  };
}

function colourOfHex(hex: string | undefined) {
  return hex ? 0xff000000 + Number.parseInt(hex.slice(1), 16) : 0;
}

// The sky the last picture was drawn with: a resting town keeps it from frame to frame.
let lastSky: { key: string; patches: readonly Flat[] } | undefined;

function skyOf(
  palette: ReturnType<typeof resolveBlockPalette>,
  view: ReturnType<typeof rasterView>,
  list: DrawList,
  mode: number,
  stage: Stage,
): { key: string; patches: readonly Flat[] } {
  const key = [
    palette.key,
    palette.edge,
    mode,
    JSON.stringify(stage.forced ?? null),
    backdropKey(palette.colours, view, list),
  ].join("|");
  if (lastSky?.key === key) return lastSky;
  const backdrop = mode === 2 ? [] : backdropOf(palette.colours, view, list);
  const shown = palette.edge ? backdrop.filter((rect) => rect.alpha === undefined) : backdrop;
  const s = skyPixel(view);
  lastSky = {
    key,
    patches: shown.map((b) =>
      flat(
        b.x,
        b.y,
        b.width,
        b.height,
        palette.colourOf(b.role, undefined),
        b.alpha ?? 1,
        b.dither,
        s,
        b.odd,
      ),
    ),
  };
  return lastSky;
}

function overlaps(a: Box, b: Box) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

/**
 * Where the picture differs from the one before, as a few areas, or undefined when so much
 * changed that it goes whole. A face that is new, gone or drawn in a new order against the faces
 * kept is redrawn where it was and where it is; every other pixel's stack is the same.
 */
export function changedAreas(before: PictureRecord, after: PictureRecord): Box[] | undefined {
  const boxes: Box[] = [];
  for (const [old, now] of [
    [before.faces, after.faces],
    [before.flats, after.flats],
  ] as const) {
    const unused = new Map<string, number[]>();
    old.forEach((piece, i) => {
      const at = unused.get(piece.sig);
      if (at) at.push(i);
      else unused.set(piece.sig, [i]);
    });
    const kept = new Array<boolean>(old.length).fill(false);
    let last = -1;
    for (const piece of now) {
      const i = unused.get(piece.sig)?.shift();
      if (i === undefined) {
        boxes.push(piece.box);
        continue;
      }
      kept[i] = true;
      if (i < last) boxes.push(piece.box);
      else last = i;
    }
    old.forEach((piece, i) => {
      if (!kept[i]) boxes.push(piece.box);
    });
  }
  const { width, height } = after;
  let areas: [number, number, number, number][] = [];
  for (const [left, top, right, bottom] of boxes) {
    const area: [number, number, number, number] = [
      Math.max(0, left - 1),
      Math.max(0, top - 1),
      Math.min(width, right + 1),
      Math.min(height, bottom + 1),
    ];
    if (area[0] < area[2] && area[1] < area[3]) areas.push(area);
  }
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < areas.length && !merged; i++) {
      for (let j = i + 1; j < areas.length; j++) {
        const a = areas[i];
        const b = areas[j];
        if (!a || !b) continue;
        const near =
          a[0] - areaGap < b[2] &&
          b[0] - areaGap < a[2] &&
          a[1] - areaGap < b[3] &&
          b[1] - areaGap < a[3];
        if (!near) continue;
        areas[i] = [
          Math.min(a[0], b[0]),
          Math.min(a[1], b[1]),
          Math.max(a[2], b[2]),
          Math.max(a[3], b[3]),
        ];
        areas.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  if (areas.length > areaLimit)
    areas = [
      areas.reduce((a, b) => [
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[2], b[2]),
        Math.max(a[3], b[3]),
      ]),
    ];
  const covered = areas.reduce((sum, [l, t, r, b]) => sum + (r - l) * (b - t), 0);
  return covered > wholeShare * width * height ? undefined : areas;
}

export interface FigureQuads {
  readonly id: number;
  readonly foot: readonly [number, number];
  /** How far the figure ever reaches either side of its foot, in figure pixels: its column. */
  readonly reach: number;
  readonly quads: readonly Quad[];
}

// The block's figure.
//
// The large creature beside the conversation is the creature the keeper is talking to, not a view
// of the town: it is drawn from the front, straight on, whatever the town's turn and eye. It plays
// what the creature does (its pose, the turn to listen, the nod, the tool's clip, the greeting, the
// walk and the wait) as that looks from the front, laid out at one scale whatever the town's, and
// never cut by a wall the town shows it behind. Its column is its reach, which no view changes, so
// its box and the name beside it stand still through every state.

/** The town's scale the block's figure is laid out at: one art pixel to one figure pixel. */
const blockScale = 2;

/**
 * The block's figure for creature `slug` in `world` as its front life left it (`standing` and the
 * cast's cues seen from the front), at `now` and `tick`, moved by its small move `offset`.
 */
export function frontFigure(
  world: BlockWorld,
  standing: ReadonlyMap<string, FacedStand>,
  slug: string,
  reach: number,
  now: number | undefined,
  tick: number,
  offset: ArtOffset | undefined,
): FigureQuads | undefined {
  const id = 1 + Number(slug.slice(1));
  if (!Number.isInteger(id) || id < 1 || id > 100 || reach < 1) return undefined;
  const cast = world.cast.filter((member) => member.slug === slug);
  const [item] = castItems({ ...world, cast }, standing, squareOn, now, tick);
  if (!item) return undefined;
  const quads: Quad[] = [];
  let body: Quad | undefined;
  for (const part of item.parts) {
    if (!("sprite" in part)) continue;
    const { sprite } = part;
    const texture = sprite.frames[frameIndex(sprite, tick)];
    if (!texture) continue;
    const [a, b, c, d, e, f] = figureMatrix(0, 0, sprite.left, sprite.top, blockScale);
    const quad: Quad = {
      figure: true,
      matrix: [a, b, c, d, e + (offset?.x ?? 0), f + (offset?.y ?? 0)],
      width: texture.width,
      height: texture.height,
      paint: { texture },
      ramp: sprite.ramp ?? item.ramp,
      light: undefined,
      fog: 0,
      haze: 0,
      hit: undefined,
    };
    quads.push(quad);
    if (!body || quad.width * quad.height > body.width * body.height)
      body = { ...quad, matrix: [a, b, c, d, e, f] };
  }
  if (!body) return undefined;
  const [a, , , d, e, f] = body.matrix;
  return { id, foot: [e + (body.width * a) / 2, f + body.height * d], reach, quads };
}

function figurePicture(figure: FigureQuads, palette: ReturnType<typeof resolveBlockPalette>) {
  const placed = figure.quads.flatMap((q) => {
    const texture = "texture" in q.paint ? q.paint.texture : undefined;
    const [a, b, c, , e, f] = q.matrix;
    if (!texture || a <= 0 || b !== 0 || c !== 0) return [];
    // One texel of a figure is one figure pixel; place it relative to the foot.
    const x = Math.round((e - figure.foot[0]) / a);
    const y = Math.round((f - figure.foot[1]) / a);
    return [{ q, texture, x, y }];
  });
  if (!placed.length) return undefined;
  const left = Math.min(...placed.map((p) => p.x));
  const top = Math.min(...placed.map((p) => p.y));
  const width = Math.max(...placed.map((p) => p.x + p.texture.width)) - left;
  const height = Math.max(...placed.map((p) => p.y + p.texture.height)) - top;
  if (width < 1 || height < 1 || width > 256 || height > 256) return undefined;
  const colours: number[] = [];
  const slots = new Map<number, number>();
  const indices = new Uint8Array(width * height);
  for (const { q, texture, x, y } of placed) {
    const roles = texture.roles.map((role) => {
      const hex = palette.colourOf(role, q.ramp, q.light, q.fog, q.haze);
      if (!hex) return 0;
      const colour = 0xff000000 + Number.parseInt(hex.slice(1), 16);
      let slot = slots.get(colour);
      if (slot === undefined && colours.length < 255) {
        colours.push(colour);
        slot = colours.length;
        slots.set(colour, slot);
      }
      return slot ?? 0;
    });
    for (let row = 0; row < texture.height; row++)
      for (let col = 0; col < texture.width; col++) {
        const index = texture.indices[row * texture.width + col] ?? 0;
        const slot = index ? (roles[index - 1] ?? 0) : 0;
        if (slot) indices[(y - top + row) * width + (x - left + col)] = slot;
      }
  }
  return {
    id: figure.id,
    foot: [-left, -top] as const,
    reach: Math.min(255, Math.max(1, Math.ceil(figure.reach))),
    width,
    height,
    colours,
    indices,
  };
}

function outlinedFace(quad: Quad): IndexedTexture {
  const { paint } = quad;
  const source = "texture" in paint ? paint.texture : undefined;
  const width = source?.width ?? Math.ceil(quad.width);
  const height = source?.height ?? Math.ceil(quad.height);
  const key = `rim|${quad.width}x${quad.height}|${"texture" in paint ? paint.texture.key : paint.fill}`;
  const roles = ["ink"];
  const slots = new Map<SystemColour, number>([["CanvasText", 1]]);
  const original = "texture" in paint ? paint.texture.roles : [paint.fill];
  const remap = original.map((role) => {
    const colour = forcedColourOf(role);
    const slot = slots.get(colour);
    if (slot !== undefined) return slot;
    slots.set(colour, roles.push(role));
    return roles.length;
  });
  const indices = new Uint8Array(width * height);
  for (let i = 0; i < indices.length; i++) {
    const index = source?.indices[i] ?? 1;
    if (index)
      indices[i] = onTheRim(quad, i % width, Math.floor(i / width)) ? 1 : (remap[index - 1] ?? 0);
  }
  return { key, width, height, roles, indices };
}

const firstPlan = 203;

/** What a press on a face takes: a creature or its workshop, the hall, the storehouse, a plan. */
function pick(q: Quad, { residentKeys, stalls }: Stage, targets: Map<number, string>) {
  const target = q.hit?.target;
  if (!target) return 0;
  if ("creature" in target) {
    const id = 1 + Number(target.creature.slice(1));
    if (!Number.isInteger(id) || id < 1 || id > 100) return 0;
    const key = residentKeys.get(target.creature);
    if (key) targets.set(id, key);
    return target.kind === "creature" ? 100 + id : id;
  }
  if (target.kind === "house") return 201;
  if (target.kind === "storehouse") return 202;
  if (target.kind === "market" && "texture" in q.paint) {
    const { marks = [] } = q.paint.texture;
    const stall = stallNames.findIndex((name) => marks.some(({ detail }) => detail === name));
    const plan = stalls?.[stall];
    if (plan !== undefined && plan < stallNames.length) return firstPlan + plan;
  }
  return 0;
}
