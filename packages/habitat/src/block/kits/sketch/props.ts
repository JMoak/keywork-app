import type { BellState, Construction, PropSpec, SpriteArt } from "../../kit.ts";
import type { Part } from "../../model.ts";
import { mixedRole, type Role } from "../../texture.ts";
import { councilTable } from "./council.ts";
import { anchored, box, filled, type Paint, placed, sameSides, spriteOf } from "./shapes.ts";
import { type SketchStyle, streetStyle } from "./style.ts";

export const sailSteps = 8;
export const driftTicks = 8;

export function propsOf(style: SketchStyle): (spec: PropSpec) => Construction {
  const street = streetStyle(style);
  return (spec) => {
    switch (spec.kind) {
      case "crate":
        return { parts: [crate(0, 0)], reach: 0 };
      case "council":
        return councilTable(style, spec.lit);
      case "monument":
        return spec.tier === 0
          ? { parts: [], reach: 0 }
          : { parts: [placed(spec.tier === 1 ? stone() : statue(), 0, 0, 0)], reach: 0 };
      case "flowers":
        return { parts: [placed(flowers(street), 0, 0, 0)], reach: 11 };
      case "tree":
        return { parts: [placed(planter(), 0, 0, 0)], reach: 0 };
      case "well":
        return { parts: [placed(style.piers ? fountain() : well(), 0, 0, 0)], reach: 0 };
      case "road-lamp":
        return {
          parts: [placed(streetLamp(street, spec.lit), 0, 0, 0)],
          reach: 0,
        };
    }
  };
}

export function crate(x: number, z: number): Part {
  return box(x - 3, x + 3, 0, 5, z - 3, z + 3, {
    sides: sameSides(cratePaint, "crate"),
    top: filled("woodHi"),
  });
}

export const chimneyPaint: Paint = (brush, width, height) => {
  brush.rect(0, 0, width, height, "stone");
  brush.rect(0, 0, width, 1, "ink");
  brush.rect(0, 3, width, 1, "slateDk");
};

export function smoke(): SpriteArt {
  return {
    detail: "smoke",
    ambient: true,
    ...spriteOf(
      Array.from({ length: 12 }, (_, tick) =>
        anchored(`smoke|${tick}`, -2, -18, 16, 18, (put) => {
          for (let n = 0; n < 16; n++) {
            const wave = n * 0.78 - (tick * Math.PI) / 6;
            const drift = Math.round(
              (n * n) / 26 + Math.sin(wave) * 1.4 + Math.sin(wave * 2) * 0.5,
            );
            const width = n < 3 ? 1 : n < 10 ? 3 : 4;
            const tint = mixedRole("smoke", "sky.0", 0.04 + Math.floor(n / 3) * 0.12);
            for (let j = 0; j < width; j++) {
              const gap = (j * 5 + n * 3 + tick) % 12;
              if (n > 7 && gap < (n - 7) * 1.15) continue;
              put(drift + j - 1, -n - 1, 1, 1, tint);
            }
          }
        }),
      ),
      Array.from({ length: 12 }, (_, tick) => tick),
    ),
  };
}

export function flag(): SpriteArt {
  return {
    wind: true,
    ...spriteOf(
      [0, 1].map((wave) =>
        anchored(`flag|${wave}`, 0, -11, 6, 11, (put) => {
          put(0, -9, 1, 9, "ink");
          put(1, -9 + wave, 3, 3, "hue.b");
          put(4, -8 - wave, 2, 3, "hue.b");
          put(1, -9 + wave, 3, 1, "hue.l");
        }),
      ),
      [0, 0, 1, 1],
    ),
  };
}

export function antenna(): SpriteArt {
  return spriteOf(
    ["err", "hue.h"].map((tip) =>
      anchored(`antenna|${tip}`, -1, -12, 3, 12, (put) => {
        put(0, -10, 1, 10, "ink");
        put(-1, -6, 3, 1, "ink");
        put(-1, -12, 3, 2, tip);
      }),
    ),
    [0, 0, 0, 0, 1, 1, 1, 1],
  );
}

export function vane(): SpriteArt {
  return spriteOf([
    anchored("vane", -3, -7, 7, 7, (put) => {
      put(0, -7, 1, 7, "ink");
      put(-3, -6, 7, 1, "ink");
      put(2, -7, 1, 3, "ink");
    }),
  ]);
}

export function bell(state: BellState): SpriteArt {
  if (state === "wrapped") return spriteOf([wrappedBell()]);
  // A ringing bell asks for the keeper: amber inside its ink rim.
  const colour: Role = state === "ringing" ? "asks" : "trimLo";
  const drawn = (swing: number) =>
    anchored(`bell|${colour}|${swing}`, -3, 0, 7, 8, (put) => {
      put(0, 0, 1, 2, "ink");
      put(-1 + swing, 1, 3, 1, colour);
      put(-2 + swing, 2, 5, 4, "ink");
      put(-1 + swing, 2, 3, 4, colour);
      put(-1 + swing, 3, 1, 2, "trimHi");
      put(-2 + swing, 5, 5, 1, colour);
      put(-2 + swing, 6, 5, 1, "ink");
      put(swing, 7, 1, 1, "ink");
    });
  return state === "ringing"
    ? { ambient: true, ...spriteOf([drawn(0), drawn(-1), drawn(1)], [1, 1, 2, 2], 0) }
    : spriteOf([drawn(0)]);
}

export function note(): SpriteArt {
  return spriteOf([
    anchored("note", -3, -6, 7, 6, (put) => {
      put(-3, -6, 7, 6, "chalk");
      put(-2, -4, 5, 1, "ink");
      put(-2, -2, 3, 1, "ink");
    }),
  ]);
}

function wrappedBell() {
  return anchored("bell|wrapped", -3, 0, 7, 8, (put) => {
    put(0, 0, 1, 2, "ink");
    put(-1, 1, 3, 1, "chalk");
    put(-2, 2, 5, 4, "chalk");
    put(-2, 6, 5, 2, "chalk");
    put(-2, 4, 5, 1, "ink");
    put(3, 4, 1, 3, "ink");
  });
}

export function star(): SpriteArt {
  return spriteOf([
    anchored("star", -2, -9, 5, 9, (put) => {
      put(0, -3, 1, 3, "ink");
      put(0, -9, 1, 1, "gold");
      put(-2, -8, 5, 1, "gold");
      put(-1, -7, 3, 1, "gold");
      put(-1, -6, 1, 1, "gold");
      put(1, -6, 1, 1, "gold");
      put(0, -8, 1, 1, "goldHi");
    }),
  ]);
}

export function stone(): SpriteArt {
  return spriteOf([
    anchored("stone", -3, -11, 6, 11, (put) => {
      put(-2, -9, 4, 9, "stone");
      put(-2, -9, 1, 9, "plasterHi");
      put(-3, -1, 6, 1, "slateDk");
      put(-1, -11, 2, 2, "gold");
    }),
  ]);
}

export function statue(): SpriteArt {
  return spriteOf([
    anchored("statue", -8, -29, 17, 29, (put) => {
      put(-8, -2, 17, 2, "ink");
      put(-8, -2, 17, 1, "trim");
      put(-6, -9, 13, 7, "ink");
      put(-5, -8, 11, 6, "slateDk");
      put(-6, -9, 13, 1, "trim");
      put(-4, -10, 9, 1, "goldDk");
      for (const side of [-1, 0, 1]) {
        const height = side < 0 ? 11 : side > 0 ? 14 : 19;
        for (let y = 0; y < height; y++) {
          const x = Math.round(side * (2 + y / 4));
          put(x - 2, -11 - y, 5, 1, "ink");
          put(x - 1, -11 - y, 3, 1, "goldDk");
          if (y < height - 2) put(x - 1, -11 - y, 2, 1, "gold");
          put(x, -11 - y, 1, 1, "goldHi");
        }
        put(3 * side, -6, 2, 2, "trim");
        put(2 * side, -5, 1, 2, "trimHi");
      }
    }),
  ]);
}

export function streetLamp(style: string, lit: boolean): SpriteArt {
  if (style === "neon") {
    const frame = anchored(`tube|${lit}`, -3, -27, 7, 27, (put) => {
      put(-3, -2, 7, 2, "ink");
      put(-2, -3, 5, 2, "stone");
      put(-1, -24, 3, 22, "ink");
      put(0, -14, 1, 11, "stone");
      put(-2, -27, 5, 15, "ink");
      put(-1, -26, 3, 13, lit ? "lamp" : "glint");
      put(0, -25, 1, 10, lit ? "paper" : "glass");
      put(-2, -16, 5, 1, "accent");
      put(-2, -12, 5, 1, "accent");
      put(-1, -5, 3, 1, lit ? "lamp" : "stone");
    });
    return { ...spriteOf([frame]), ...(lit ? { halo: 6 } : {}) };
  }
  if (style === "lantern") {
    const frame = anchored(`paper-lamp|${lit}`, -3, -28, 12, 28, (put) => {
      put(-2, -26, 3, 26, "ink");
      put(-1, -25, 1, 24, "woodHi");
      put(-3, -3, 7, 3, "timber");
      put(-3, -27, 11, 3, "ink");
      put(-2, -26, 10, 1, "woodHi");
      put(0, -24, 3, 2, "timber");
      put(4, -24, 1, 3, "ink");
      put(1, -22, 7, 10, "ink");
      put(0, -21, 9, 8, "ink");
      put(1, -20, 7, 6, lit ? "lamp" : "paper");
      put(2, -21, 5, 8, lit ? "lampHi" : "plaster");
      put(3, -20, 2, 6, "paper");
      for (const y of [-20, -17, -14]) put(1, y, 7, 1, lit ? "lamp" : "woodHi");
      put(4, -12, 1, 3, "accent");
      put(3, -10, 3, 2, "accent");
    });
    return { ...spriteOf([frame]), ...(lit ? { halo: 11 } : {}) };
  }
  if (style === "terrace") {
    const frame = anchored(`globe|${lit}`, -5, -25, 11, 25, (put) => {
      put(-3, -2, 7, 2, "timberDk");
      put(-2, -5, 5, 4, "wood");
      put(-1, -17, 3, 14, "ink");
      put(0, -16, 1, 13, "stone");
      put(-3, -17, 7, 2, "timber");
      for (let y = -4; y <= 4; y++) {
        const r = Math.round(Math.sqrt(20 - y * y));
        put(-r, y - 21, r * 2 + 1, 1, "ink");
        if (Math.abs(y) < 4) put(-r + 1, y - 21, r * 2 - 1, 1, lit ? "lampHi" : "glint");
      }
      put(-2, -23, 2, 3, "paper");
      put(-2, -16, 5, 1, "woodHi");
    });
    return { ...spriteOf([frame]), ...(lit ? { halo: 5 } : {}) };
  }
  return steppedLamp(lit);
}

export function well(): SpriteArt {
  return spriteOf([
    anchored("well", -6, -16, 12, 16, (put) => {
      put(-5, -5, 10, 5, "stone");
      put(-5, -6, 10, 1, "ink");
      put(-5, -1, 10, 1, "slateDk");
      put(-5, -14, 1, 8, "woodDk");
      put(4, -14, 1, 8, "woodDk");
      put(-6, -16, 12, 2, "wood");
      put(-6, -16, 12, 1, "woodHi");
      put(0, -14, 1, 5, "ink");
    }),
  ]);
}

export function planter(): SpriteArt {
  return spriteOf([
    anchored("planter", -12, -32, 25, 32, (put) => {
      put(-6, -5, 13, 5, "ink");
      put(-5, -4, 11, 3, "stone");
      put(-6, -5, 13, 1, "trim");
      put(-3, -4, 7, 2, "slateDk");
      put(-1, -4, 3, 1, "trimLo");
      put(-1, -19, 3, 14, "woodDk");
      put(0, -14, 1, 9, "woodHi");
      for (let j = 0; j < 8; j++) {
        put(-j, -10 - j, 2, 2, "wood");
        put(j, -12 - j, 2, 2, "woodDk");
      }
      for (const [x, y, w] of [
        [-5, -18, 7],
        [5, -18, 7],
        [0, -23, 9],
        [-6, -22, 5],
        [5, -22, 5],
        [0, -27, 5],
      ] as const) {
        put(x - w, y - 1, w * 2 + 1, 5, "leafLo");
        put(x - w + 2, y + 3, w * 2 - 4, 3, "leafLo");
        put(x - w + 1, y - 3, w * 2 - 1, 5, "leaf");
        put(x - w + 3, y - 5, w * 2 - 5, 4, "leaf");
        put(x - w + 2, y - 3, 4, 2, "leafHi");
        put(x - 1, y - 5, 3, 2, "leafHi");
        put(x + 2, y + 1, 2, 2, "leafLo");
        put(x - 3, y + 2, 2, 2, "leaf");
        put(x - w, y + 1, 2, 2, "leaf");
        put(x - 3, y - 4, 2, 1, "leafHi");
        put(x + 1, y - 2, 2, 2, "leafLo");
        put(x + w - 2, y, 2, 1, "leafHi");
      }
    }),
  ]);
}

export function flowers(style: string): SpriteArt {
  return spriteOf([
    anchored(`flowers|${style}`, -8, -11, 17, 11, (put) => {
      put(-7, -5, 15, 5, "ink");
      put(-6, -4, 13, 3, "stone");
      put(-5, -3, 11, 2, "slateDk");
      put(-8, -5, 17, 1, "trim");
      if (style === "neon") {
        put(-6, -4, 13, 3, "timber");
        put(-8, -5, 17, 1, "lamp");
        put(-6, -2, 13, 1, "accent");
      } else if (style === "lantern") {
        put(-7, -5, 15, 4, "wood");
        put(-8, -5, 17, 1, "woodHi");
        for (const x of [-5, 0, 5]) put(x, -4, 1, 4, "woodDk");
      } else if (style === "terrace") {
        put(-8, -5, 17, 2, "wood");
        put(-6, -3, 13, 3, "woodDk");
        put(-5, -3, 9, 2, "wood");
        put(-7, -5, 15, 1, "woodHi");
      }
      for (let x = -6; x <= 6; x += 2) {
        put(x - 1, -7, 3, 2, "leafLo");
        put(x, -8 - Math.abs(x % 3), 2, 3, "leaf");
        put(x, -8 - Math.abs(x % 3), 1, 1, "leafHi");
      }
      for (const [x, y, role] of [
        [-4, -8, "paper"],
        [0, -10, "lampHi"],
        [5, -8, "paper"],
      ] as const) {
        put(x - 1, y, 3, 1, role);
        put(x, y - 1, 1, 3, role);
        put(x, y, 1, 1, style === "neon" ? "lamp" : "accent");
      }
    }),
  ]);
}

export function fountain(): SpriteArt {
  return spriteOf(
    [0, 1, 2, 3].map((spray) =>
      anchored(`fountain|${spray}`, -14, -23, 29, 23, (put) => {
        for (const [w, y] of [
          [14, -5],
          [10, -12],
          [6, -19],
        ] as const) {
          put(-w, y, 2 * w + 1, 3, "ink");
          put(-w + 1, y + 1, 2 * w - 1, 1, "trimLo");
          put(-w, y, 2 * w + 1, 1, "trimHi");
          put(-w + 2, y - 1, 2 * w - 3, 1, "water");
          if (w === 14) {
            put(-12, y + 2, 25, 3, "stone");
            for (let i = -10; i <= 10; i += 5) put(i, y + 2, 1, 3, "slateDk");
          } else {
            put(-3, y + 2, 7, 1, "stone");
            put(-2, y + 3, 5, 3, "trimLo");
            put(-1, y + 3, 1, 3, "trim");
            for (const s of [-1, 1]) {
              put(s * w, y + 1, 1, 5, "water");
              put(s * (w + 1), y + 1 + spray, 1, 2, "paper");
              put(s * (w + 2), y + 5, 1, 1, "water");
            }
          }
        }
        put(-1, -22, 3, 3, "trim");
        put(0, -23, 1, 3, "paper");
        put(-3, -22, 1, 2, "water");
        put(3, -22, 1, 2, "water");
      }),
    ),
    [0, 0, 1, 1, 2, 2, 3, 3],
  );
}

export function steppedLamp(lit: boolean): SpriteArt {
  const frame = anchored(`stepped-lamp|${lit}`, -4, -29, 9, 29, (put) => {
    put(-1, -22, 3, 21, "ink");
    put(0, -20, 1, 19, "trimLo");
    put(0, -20, 1, 8, "trim");
    put(-3, -2, 7, 2, "ink");
    put(-2, -5, 5, 4, "ink");
    put(-1, -4, 3, 3, "stone");
    put(-2, -5, 5, 1, "trim");
    put(-3, -2, 7, 1, "trimLo");
    put(-3, -26, 7, 6, "ink");
    put(-2, -26, 5, 5, lit ? "lamp" : "glint");
    put(-1, -25, 3, 4, lit ? "lampHi" : "glass");
    put(0, -25, 1, 4, lit ? "paper" : "glint");
    put(-2, -25, 1, 4, lit ? "lamp" : "glint");
    put(2, -25, 1, 4, lit ? "lamp" : "glint");
    put(0, -25, 1, 4, "wood");
    put(-2, -20, 5, 1, "trim");
    put(-1, -19, 3, 1, "stone");
    put(-4, -27, 9, 2, "ink");
    put(-3, -26, 7, 1, "trimHi");
    put(-2, -28, 5, 1, "trimLo");
    put(-1, -29, 3, 1, "ink");
    put(0, -29, 1, 1, lit ? "lampHi" : "trim");
  });
  return { ...spriteOf([frame]), ...(lit ? { halo: 6 } : {}) };
}

export function porchLantern(lit: boolean): SpriteArt {
  const frame = anchored(`porch-lamp|${lit}`, -3, 0, 7, 10, (put) => {
    put(0, 0, 1, 3, "trim");
    put(-2, 2, 5, 7, "ink");
    put(-3, 3, 7, 1, "trimLo");
    put(-1, 4, 3, 4, lit ? "lamp" : "glass");
    put(0, 4, 1, 3, lit ? "lampHi" : "glint");
    put(-1, 8, 3, 1, "trim");
    put(0, 9, 1, 1, "trimLo");
  });
  return { ...spriteOf([frame]), detail: "porch", ...(lit ? { halo: 6 } : {}) };
}

export function sails(turning: "still" | "drift" | "quick", cloth: Role = "plaster"): SpriteArt {
  const steps = turning === "still" ? 1 : sailSteps;
  const frames = Array.from({ length: steps }, (_, step) =>
    anchored(`sails|${cloth}|${step}`, -22, -22, 45, 45, (put) => {
      const angle = (step * Math.PI) / 16;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      for (let y = -20; y <= 20; y++) {
        for (let x = -20; x <= 20; x++) {
          const u = Math.abs(x * c + y * s);
          const v = Math.abs(y * c - x * s);
          const reach = Math.max(u, v),
            across = Math.min(u, v);
          if (reach < 2 || reach > 19) continue;
          const width = Math.min(4, reach * 0.32, (20 - reach) * 1.5);
          if (across > width + 0.7) continue;
          const edge = across > width || across < 0.48;
          const shade = Math.floor(reach) % 5 === 0 || across > width - 1;
          put(x, y, 1, 1, edge ? "ink" : shade ? "trimLo" : cloth);
        }
      }
      put(-2, -2, 5, 5, "ink");
      put(-1, -1, 3, 3, "trim");
      put(0, 0, 1, 1, "slateDk");
    }),
  );
  if (turning === "still") return spriteOf(frames);
  const pace = turning === "quick" ? 1 : driftTicks;
  return {
    ambient: true,
    ...spriteOf(
      frames,
      Array.from({ length: sailSteps * pace }, (_, tick) => Math.floor(tick / pace) % sailSteps),
      0,
    ),
  };
}

const cratePaint: Paint = (brush, width, height) => {
  brush.rect(0, 0, width, height, "wood");
  brush.rect(0, 0, width, 1, "woodHi");
  brush.rect(0, height - 1, width, 1, "woodDk");
  brush.rect(0, 0, 1, height, "ink");
  brush.rect(width - 1, 0, 1, height, "ink");
  for (let i = 1; i < height - 1; i++) brush.dot(width - 1 - i, i, "woodDk");
};
