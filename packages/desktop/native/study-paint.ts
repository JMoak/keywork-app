import {
  type Appearance,
  deviceMatrix,
  figurePixel,
  kits,
  type Picture,
  resolveBlockPalette,
} from "../../habitat/src/block/index.ts";
import { paintPicture, textureCache } from "../../ui/src/panes/stead/block/paint.ts";

type Input = {
  picture: Picture;
  width: number;
  height: number;
  style: number;
  appearance: Appearance;
  rgba: string;
  hits: string;
};
const bytes = (encoded: string) => Uint8ClampedArray.from(atob(encoded), (s) => s.charCodeAt(0));
function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const ctx = element.getContext("2d");
  if (!ctx) throw new Error("Missing canvas");
  return ctx;
}

export function measure({ picture, width, height, style, appearance, rgba, hits }: Input) {
  const kit = kits[style];
  if (!kit) throw new Error("Unknown kit");
  const palette = resolveBlockPalette(kit, appearance);
  const { view } = picture.list;
  const full = canvas(view.width, view.height);
  paintPicture(
    full,
    picture,
    palette,
    textureCache(() => palette),
  );
  const ref = canvas(width, height),
    rust = canvas(width, height),
    diff = canvas(width, height);
  ref.drawImage(full.canvas, 0, 0);
  const a = ref.getImageData(0, 0, width, height).data;
  const b = bytes(rgba),
    ids = bytes(hits);
  if (b.length !== a.length || ids.length !== width * height)
    throw new Error("Frame size mismatch");
  rust.putImageData(new ImageData(b, width, height), 0, 0);
  const mask = diff.createImageData(width, height);
  const residents = new Set<number>();
  let exact = 0,
    visible = 0,
    body = 0,
    bodyDiff = 0,
    bodyExact = 0,
    structure = 0,
    structureDiff = 0;
  for (let i = 0; i < ids.length; i++) {
    const offset = i * 4;
    const err = Math.max(
      ...[0, 1, 2].map((c) => Math.abs((a[offset + c] ?? 0) - (b[offset + c] ?? 0))),
    );
    if (!err) exact++;
    if (err > 12) visible++;
    const id = ids[i] ?? 0;
    if (id > 100 && id <= 200) {
      residents.add(id);
      body++;
      if (!err) bodyExact++;
      if (err) bodyDiff++;
    } else if (id) {
      structure++;
      if (err > 12) structureDiff++;
    }
    const differs = id > 100 && id <= 200 ? err > 0 : err > 12;
    mask.data.set(differs ? [255, Math.max(85, 234 - err), 118, 255] : [18, 20, 31, 255], offset);
  }
  // The painters can agree even when the sample puts a lamp in front of
  // somebody's face. Check the opening silhouettes against the source art.
  let covered = 0;
  for (const q of picture.list.quads) {
    const target = q.hit?.target;
    if (target?.kind !== "creature" || !("texture" in q.paint)) continue;
    const texture = q.paint.texture;
    const id = 101 + Number(target.creature.slice(1));
    const [a, b, c, d, x, y] = deviceMatrix(q, view.scale, picture.list.atRest);
    if (
      a !== figurePixel(view.scale) ||
      d !== a ||
      b ||
      c ||
      !Number.isInteger(x) ||
      !Number.isInteger(y)
    )
      throw new Error("Resident left the device pixel grid");
    for (let i = 0; i < texture.indices.length; i++) {
      if (!texture.indices[i]) continue;
      const u = (i % texture.width) + 0.5,
        v = Math.floor(i / texture.width) + 0.5;
      const px = Math.floor(x + a * u + c * v);
      const py = Math.floor(y + b * u + d * v);
      if (px < 0 || py < 0 || px >= width || py >= height || ids[py * width + px] !== id) covered++;
    }
  }
  diff.putImageData(mask, 0, 0);
  const png = (ctx: CanvasRenderingContext2D) => ctx.canvas.toDataURL().split(",")[1];
  return {
    ref: png(ref),
    rust: png(rust),
    diff: png(diff),
    stats: {
      covered,
      pixels: ids.length,
      exact,
      visible,
      body,
      bodyDiff,
      bodyExact,
      residents: residents.size,
      structure,
      structureDiff,
    },
  };
}
Object.assign(window, { measureTown: measure });
