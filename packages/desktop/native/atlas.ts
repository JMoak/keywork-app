import { resolvePalette, withFixedColours } from "../../habitat/src/render/index.ts";
import {
  type CreatureId,
  creatureIds,
  type IndexedFrame,
  loadSkin,
  mirrorFrame,
  transparent,
} from "../../habitat/src/skins/index.ts";
import { hexChannels } from "../../ui/src/theme/contrast.ts";
import { mixOklab } from "../../ui/src/theme/oklab.ts";
import { keyworkNight } from "../../ui/src/theme/themes.ts";
import { themeVariables } from "../../ui/src/theme/variables.ts";

const hues: Record<CreatureId, number | undefined> = {
  cairn: 2,
  tessera: 6,
  folio: 1,
  purl: 3,
  hush: 7,
  knot: undefined,
  beaver: 4,
  newfie: 8,
  hippo: 5,
};

export function atlas(): Uint8Array {
  return Buffer.concat(
    creatureIds.map((id) =>
      strip(id, hues[id], id === "beaver" ? "look" : id === "folio" ? "celebrate" : "wave"),
    ),
  );
}

const tokens = themeVariables(keyworkNight);
const night = {
  appearance: keyworkNight.appearance,
  read: (name: string) => tokens[name] ?? "",
  mix: mixOklab,
};

function strip(
  id: CreatureId,
  hueStop: number | undefined,
  gesture: "wave" | "look" | "celebrate",
) {
  const loaded = loadSkin(id);
  if (!loaded.ok) throw new Error(`Invalid ${id} skin: ${loaded.faults.join(", ")}`);
  const { skin, sliced } = loaded;
  const palette = withFixedColours(resolvePalette(night, { hueStop }), skin.fixed);
  const rgba = palette.map((color, index) =>
    index === transparent ? [0, 0, 0, 0] : [...hexChannels(color), 255],
  );
  const play = (pose: "idle" | typeof gesture) => {
    const row = skin.rows[pose];
    const beats = pose === "look" ? [1, 2, 1] : row.ms.map((_, i) => i);
    return beats.map((index) => {
      const frame = sliced.frame(pose, index);
      const ms = row.ms[index];
      if (!ms || ms > 65535) throw new Error(`Invalid duration for ${id} ${pose}`);
      return { frame: id === "folio" ? mirrorFrame(frame) : frame, ms };
    });
  };
  const frames = [...play("idle"), ...play(gesture)];
  const { x, y, width, height } = bounds(frames.map((beat) => beat.frame));
  if (width > 255 || height > 255 || frames.length > 255) {
    throw new Error(`Native sprite too large: ${id}`);
  }

  const bytes = Buffer.alloc(3 + frames.length * (2 + width * height * 4));
  bytes.set([width, height, frames.length]);
  let offset = 3;
  for (const { frame, ms } of frames) {
    offset = bytes.writeUInt16LE(ms, offset);
    for (let row = y; row < y + height; row++) {
      for (let col = x; col < x + width; col++) {
        const pixel = rgba[frame.indices[row * frame.width + col] ?? -1];
        if (!pixel) throw new Error(`Missing palette entry for ${id}`);
        bytes.set(pixel, offset);
        offset += 4;
      }
    }
  }
  return bytes;
}

function bounds(frames: readonly IndexedFrame[]) {
  let x = Infinity;
  let y = Infinity;
  let right = -1;
  let bottom = -1;
  for (const { width, indices } of frames) {
    indices.forEach((index, i) => {
      if (index === transparent) return;
      const col = i % width;
      const row = Math.floor(i / width);
      x = Math.min(x, col);
      y = Math.min(y, row);
      right = Math.max(right, col);
      bottom = Math.max(bottom, row);
    });
  }
  if (right < x) throw new Error("Empty native sprite");
  return { x, y, width: right - x + 1, height: bottom - y + 1 };
}
