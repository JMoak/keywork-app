import {
  type Appearance,
  type BlockWorld,
  backdropOf,
  type DrawList,
  deviceMatrix,
  firefliesOf,
  forcedBlockPalette,
  forcedColourOf,
  glowAlpha,
  type IndexedTexture,
  type Kit,
  onTheRim,
  outlined,
  paintOrder,
  type Quad,
  type Ring,
  rasterStep,
  rasterView,
  resolveBlockPalette,
  ringMask,
  type SystemColour,
  type SystemColours,
  skyPixel,
  townExtent,
  viewOf,
} from "../../habitat/src/block/index.ts";

import { framedIn } from "../../ui/src/panes/stead/framing.ts";

interface Stage {
  residentKeys: ReadonlyMap<string, string>;
  forced?: SystemColours | undefined;
  width: number;
  height: number;
  room: number;
  skyWidth: number;
  skyHeight: number;
}

export function townView(town: BlockWorld, eye: number, stage: Stage) {
  const { width, room, skyWidth, skyHeight } = stage;
  const lens = { orbit: true };
  const fit = framedIn({ x: 0, y: 0, width, height: room })({
    width: skyWidth,
    height: skyHeight,
    dpr: 1,
    extent: townExtent(town, eye, lens),
  });
  return viewOf(town, skyWidth, skyHeight, eye, {
    ...lens,
    slab: fit.slab,
    scale: fit.scale,
    step: rasterStep(fit.scale, width, stage.height),
    pan: fit.pan,
    offset: fit.offset,
  });
}

const buffer = Buffer.allocUnsafe(3 * 1024 * 1024);

export function packPicture(
  list: DrawList,
  kit: Kit,
  appearance: Appearance,
  tick: number,
  mode: number,
  stage: Stage,
  cadence = 0,
  arrival?: { id: number; ring: Ring; elapsed: number },
) {
  const step = list.view.step ?? 1;
  const width = Math.ceil(stage.width / step);
  const height = Math.ceil(stage.height / step);
  const view = rasterView(list.view);
  const { scale } = view;
  const palette = stage.forced
    ? forcedBlockPalette(kit, appearance, stage.forced)
    : resolveBlockPalette(kit, appearance);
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
    cursor = buffer.writeUInt32LE(hex ? 0xff000000 + Number.parseInt(hex.slice(1), 16) : 0, cursor);
  }
  function patch(
    x: number,
    y: number,
    w: number,
    h: number,
    role: string,
    alpha = 1,
    dither = false,
  ) {
    cursor = buffer.writeInt16LE(Math.round(x), cursor);
    cursor = buffer.writeInt16LE(Math.round(y), cursor);
    short(Math.round(w));
    short(Math.round(h));
    color(palette.colourOf(role, undefined));
    byte(Math.round(alpha * 255));
    byte(dither ? skyPixel(view) : 0);
  }
  short(width);
  short(height);
  color(mode === 2 ? undefined : palette.background);
  const backdrop = mode === 2 ? [] : backdropOf(palette.colours, view, list);
  const sky = palette.edge ? backdrop.filter((rect) => rect.alpha === undefined) : backdrop;
  short(sky.length);
  for (const b of sky) patch(b.x, b.y, b.width, b.height, b.role, b.alpha, b.dither);

  const targets = new Map<number, string>();
  const textures = new Map<string, number>();
  short(list.quads.length);
  const ordered = paintOrder(list.quads);
  for (const q of ordered) {
    const [a, b, c, d, x, y] = deviceMatrix(q, scale, list.atRest);
    float(a);
    float(b);
    float(c);
    float(d);
    float(x);
    float(y);
    float(q.width);
    float(q.height);
    byte(pick(q, stage.residentKeys, targets));
    const paint = outlined(q, palette) ? { texture: outlinedFace(q) } : q.paint;
    const texture = "texture" in paint ? paint.texture : undefined;
    if (texture) {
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
    const roles = "texture" in paint ? paint.texture.roles : [paint.fill];
    byte(roles.length);
    for (const role of roles) color(palette.colourOf(role, q.ramp, q.light, q.fog, q.haze));
  }
  const lights = mode === 2 || palette.edge ? [] : firefliesOf(palette.colours, view, list, tick);
  short(lights.length);
  const s = skyPixel(view);
  for (const l of lights) patch(l.x * s, l.y * s, s, s, l.role, l.alpha);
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
  if (cadence) {
    byte(0x4d);
    byte(cadence);
    if (arrival) {
      cursor = buffer.writeUInt32LE(arrival.id, cursor);
      short(scale);
      color(palette.colourOf("lampHi", undefined) ?? palette.background);
      byte(glowAlpha[2]);
      byte(glowAlpha[3]);
      const marks = ringMask(
        arrival.ring,
        arrival.elapsed,
        Math.ceil(width / scale),
        Math.ceil(height / scale),
      );
      for (let i = 0; i < marks.length; ) {
        const mark = marks[i] ?? 0;
        let run = 1;
        while (run < 64 && marks[i + run] === mark) run++;
        byte((mark << 6) | (run - 1));
        i += run;
      }
    }
  }
  return buffer.toString("hex", 0, cursor);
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

function pick(q: Quad, keys: ReadonlyMap<string, string>, targets: Map<number, string>) {
  const target = q.hit?.target;
  if (!target) return 0;
  if ("creature" in target) {
    const id = 1 + Number(target.creature.slice(1));
    if (!Number.isInteger(id) || id < 1 || id > 100) return 0;
    const key = keys.get(target.creature);
    if (key) targets.set(id, key);
    return target.kind === "creature" ? 100 + id : id;
  }
  if (target.kind === "house") return 201;
  if (target.kind === "storehouse") return 202;
  return 0;
}
