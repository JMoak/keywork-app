import {
  identityRamp,
  kits,
  mixHex,
  resolveBlockPalette,
} from "../../../../habitat/src/block/index.ts";
import {
  creatureIds,
  creatureInk,
  firstFixed,
  loadSkin,
  mirrorFrame,
  transparent,
} from "../../../../habitat/src/skins/index.ts";
import { hexChannels, wcagContrast } from "../../../../ui/src/theme/contrast.ts";
import { keyworkDay, keyworkNight } from "../../../../ui/src/theme/themes.ts";

export function portraits(night: string, day: string) {
  const colours = kits.flatMap((kit) =>
    (["night", "day"] as const).flatMap((light) => {
      const palette = resolveBlockPalette(kit, light);
      if (palette.colours.hues.length !== 8) throw new Error("Expected eight coat colours");
      return palette.colours.hues.flatMap((base, coat) => {
        const ramp = identityRamp(coat);
        const shades = ["ink", "hue.d", "hue.m", "hue.b", "hue.l", "hue.h", "paper"].map((role) => {
          const hex = palette.colourOf(role, ramp);
          if (!hex) throw new Error("Missing portrait colour " + role);
          return hex;
        });
        const ground = light === "day" ? day : night;
        const lift = (light === "day" ? keyworkDay : keyworkNight).tokens.panelLift;
        const ink = light === "day" ? shades[0] : shades[6];
        if (!ink) throw new Error("Missing portrait ink");
        let name = base;
        for (
          let i = 1;
          i <= 20 && (wcagContrast(name, ground) < 5 || wcagContrast(name, lift) < 4.5);
          i++
        )
          name = mixHex(base, ink, i / 20);
        return [...shades, name].flatMap(hexChannels);
      });
    }),
  );
  return Buffer.concat([
    Buffer.from(colours),
    ...creatureIds.map((id) => {
      const loaded = loadSkin(id);
      if (!loaded.ok) throw new Error("Invalid portrait " + id);
      const idle = loaded.sliced.frame("idle", 0);
      const { width, indices } = id === "folio" ? mirrorFrame(idle) : idle;
      let left = width,
        top = idle.height,
        right = 0,
        bottom = 0;
      indices.forEach((index, i) => {
        if (index === transparent) return;
        const x = i % width,
          y = Math.floor(i / width);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
      });
      if (right <= left || bottom <= top || right - left > 255 || bottom - top > 255)
        throw new Error("Invalid portrait size");
      const bytes = [right - left, bottom - top];
      for (let y = top; y < bottom; y++)
        for (let x = left; x < right; x++) {
          const index = indices[y * width + x] ?? transparent;
          if (index === transparent) bytes.push(0, 0, 0, 0);
          else if (index >= creatureInk && index < firstFixed)
            bytes.push(0, 0, 0, index - creatureInk + 1);
          else {
            const fixed = loaded.skin.fixed?.[index - firstFixed];
            if (!fixed) throw new Error("Missing portrait pixel " + id);
            bytes.push(...hexChannels(fixed), 255);
          }
        }
      return Buffer.from(bytes);
    }),
  ]);
}
