import {
  type Appearance,
  backdropOf,
  type DrawList,
  deviceMatrix,
  figureRectsOf,
  firefliesOf,
  type Kit,
  type Quad,
  resolveBlockPalette,
} from "../../habitat/src/block/index.ts";

export function packPicture(
  list: DrawList,
  kit: Kit,
  appearance: Appearance,
  tick: number,
  mode: number,
  stage: { width: number; height: number; room: number; skyWidth: number; skyHeight: number },
  nativeGrid: boolean,
) {
  const { width, height } = stage;
  const { scale, dx, dy } = fit(list, mode, width, stage.room, nativeGrid);
  const figures =
    mode === 0 && !Number.isInteger(scale) && scale >= 0.8 ? figureRectsOf(list) : undefined;
  const view = nativeGrid ? list.view : { ...list.view, scale: Math.max(1, Math.round(scale)) };
  const palette = resolveBlockPalette(kit, appearance);
  const buffer = Buffer.allocUnsafe(3 * 1024 * 1024);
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
    byte(dither ? (mode === 2 ? view.scale : skyView.scale) : 0);
  }
  short(width);
  short(height);
  color(mode === 2 ? undefined : palette.background);
  const skyView = nativeGrid ? view : { ...view, width: stage.skyWidth, height: stage.skyHeight };
  const sky = mode === 2 ? [] : backdropOf(palette.colours, skyView);
  short(sky.length);
  for (const b of sky) patch(b.x, b.y, b.width, b.height, b.role, b.alpha, b.dither);

  const textures = new Map<string, number>();
  short(list.quads.length);
  for (const q of list.quads) {
    // Anchor the complete sprite and its occluded pixels to the same foot. When
    // a narrow pane needs fractional scenery, each texel still has equal weight.
    const target = q.hit?.target;
    const rect = target?.kind === "creature" ? figures?.get(target.creature) : undefined;
    const pixel = rect ? Math.round(scale) : scale;
    const [a, b, c, d, x, y] = deviceMatrix(q, pixel, list.atRest && !rect);
    float(a);
    float(b);
    float(c);
    float(d);
    if (rect) {
      float(Math.round(x + dx + (rect.x + rect.width / 2) * (scale - pixel)));
      float(Math.round(y + dy + (rect.y + rect.height) * (scale - pixel)));
    } else {
      float(x + dx);
      float(y + dy);
    }
    float(q.width);
    float(q.height);
    byte(pick(q));
    const texture = "texture" in q.paint ? q.paint.texture : undefined;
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
    const roles = "texture" in q.paint ? q.paint.texture.roles : [q.paint.fill];
    byte(roles.length);
    for (const role of roles) color(palette.colourOf(role, q.ramp, q.light, q.fog, q.haze));
  }
  const lights =
    mode === 2
      ? []
      : firefliesOf(palette.colours, view, (list.pivot.y * scale + dy) / view.scale, tick);
  short(lights.length);
  for (const l of lights)
    patch(l.x * view.scale, l.y * view.scale, view.scale, view.scale, l.role, l.alpha);
  return buffer.toString("hex", 0, cursor);
}

function pick(q: Quad) {
  const target = q.hit?.target;
  if (!target) return 0;
  if ("creature" in target)
    return Number(target.creature.slice(1)) + 1 + (target.kind === "creature" ? 100 : 0);
  if (target.kind === "house") return 201;
  if (target.kind === "storehouse") return 202;
  return 0;
}

// Approach the pixel grid continuously so a camera glide never changes zoom in one step.
function pixelScale(ideal: number) {
  if (!(ideal > 0 && Number.isFinite(ideal))) throw new Error("Empty town geometry");
  if (ideal < 1) return ideal;
  const base = Math.floor(ideal);
  const fraction = ideal - base;
  const t = Math.min(1, Math.max(0, (fraction - 0.06) / 0.24));
  return base + fraction * t * t * (3 - 2 * t);
}

function fit(list: DrawList, mode: number, width: number, height: number, nativeGrid: boolean) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const {
    matrix: [a, b, c, d, x, y],
    width: w,
    height: h,
  } of list.quads) {
    left = Math.min(left, x + Math.min(0, a * w) + Math.min(0, c * h));
    right = Math.max(right, x + Math.max(0, a * w) + Math.max(0, c * h));
    top = Math.min(top, y + Math.min(0, b * w) + Math.min(0, d * h));
    bottom = Math.max(bottom, y + Math.max(0, b * w) + Math.max(0, d * h));
  }
  if (nativeGrid) {
    // A diagonal projection can extend beyond the unrotated town extent.
    // Keep the original camera unless the island would run outside the pane.
    const s = list.view.scale;
    const cx = width / 2,
      cy = height / 2;
    const shrink = Math.min(
      1,
      (cx - 2) / Math.max(cx - s * left, s * right - cx, 1),
      (cy - 2) / Math.max(cy - s * top, s * bottom - cy, 1),
    );
    return { scale: s * shrink, dx: cx * (1 - shrink), dy: cy * (1 - shrink) };
  }
  const across = right - left,
    down = bottom - top;
  const ideal = Math.min((width * 0.93) / across, (height * (mode === 2 ? 0.94 : 0.89)) / down);
  const scale = pixelScale(ideal);
  const round = (n: number) => (list.atRest ? Math.round(n) : n);
  return {
    scale,
    dx: round((width - scale * (left + right)) / 2),
    dy: round((height - scale * (top + bottom)) / 2),
  };
}
