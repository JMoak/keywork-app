import type { PoseName } from "@keywork-app/habitat";
import { type Palette, withFixedColours } from "@keywork-app/habitat/render";
import type { LoadedSkinOk } from "@keywork-app/habitat/skins";

const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const strips = new WeakMap<LoadedSkinOk, Map<PoseName, Strip>>();

interface Strip {
  readonly ms: number[];
  readonly colors: number[];
  readonly pixels: string;
}

export function nativeSprite(
  loaded: LoadedSkinOk,
  clip: PoseName,
  palette: Palette,
  plate: string,
  x: number,
  y: number,
  seed: number,
): string | undefined {
  const { width, height } = loaded.skin.cell;
  if (width > 84 || height > 68) return;
  const poses = strips.get(loaded) ?? new Map<PoseName, Strip>();
  const strip = poses.get(clip) ?? encode(loaded, clip);
  if (!strip) return;
  poses.set(clip, strip);
  strips.set(loaded, poses);
  const full = withFixedColours(palette, loaded.skin.fixed);
  const colors = strip.colors.map((index) => (index === 0 ? plate : full[index]));
  if (colors.some((color) => !color || !/^#[\da-f]{6}$/i.test(color))) return;
  const phase = loaded.skin.rows[clip].loop ? Math.imul(seed, 40503) & 65535 : 0;
  return [
    "sprite",
    x,
    y,
    width,
    height,
    phase,
    strip.ms.join(","),
    colors.join(","),
    strip.pixels,
  ].join(" ");
}

function encode(loaded: LoadedSkinOk, clip: PoseName): Strip | undefined {
  const { skin, sliced } = loaded;
  const colors: number[] = [];
  const lookup: string[] = [];
  const glyphs: string[] = [];
  const ms: number[] = [];
  const row = skin.rows[clip];
  const poses = [clip];
  if (row.fallback) poses.push(row.fallback);
  if (row.frames === 1 && (clip === "sit" || clip === "wait")) poses.push("idle");
  for (const pose of poses) {
    const timing = skin.rows[pose];
    for (let frame = 0; frame < timing.frames && ms.length < 12; frame++) {
      const hold = timing.ms[frame];
      if (hold === undefined || hold < 60 || hold > 5000) return;
      ms.push(pose === clip && row.frames === 1 ? Math.max(3000, hold) : hold);
      for (const color of sliced.frame(pose, frame).indices) {
        let glyph = lookup[color];
        if (!glyph) {
          glyph = digits[colors.length];
          if (!glyph) return;
          lookup[color] = glyph;
          colors.push(color);
        }
        glyphs.push(glyph);
      }
    }
  }
  return { ms, colors, pixels: glyphs.join("") };
}
