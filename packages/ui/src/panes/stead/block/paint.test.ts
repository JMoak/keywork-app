import {
  type Backdrop,
  checkerPaints,
  type DrawList,
  decoSilverKit,
  resolveBlockPalette,
} from "@keywork-app/habitat/block";
import { afterEach, describe, expect, it, vi } from "vitest";
import { paintPicture, textureCache } from "./paint.ts";

interface Pixels {
  readonly canvas: { width: number; height: number };
  readonly pixels: Map<number, string>;
}

// A canvas that keeps which colour each whole pixel holds, enough for the sky's flat paint.
function pixelCanvases() {
  const held = new WeakMap<object, Pixels>();
  const contextOf = (canvas: { width: number; height: number }) => {
    const known = held.get(canvas);
    if (known) return known;
    const pixels = new Map<number, string>();
    const context = {
      canvas,
      pixels,
      fillStyle: "",
      globalAlpha: 1,
      imageSmoothingEnabled: true,
      setTransform: () => undefined,
      fillRect(x: number, y: number, w: number, h: number) {
        for (let j = Math.max(0, y); j < Math.min(canvas.height, y + h); j++)
          for (let i = Math.max(0, x); i < Math.min(canvas.width, x + w); i++)
            pixels.set(j * canvas.width + i, context.fillStyle);
      },
      drawImage(
        source: { width: number; height: number },
        sx: number,
        sy: number,
        sw: number,
        sh: number,
        dx: number,
        dy: number,
      ) {
        const from = held.get(source);
        for (let j = 0; j < sh; j++)
          for (let i = 0; i < sw; i++) {
            const colour = from?.pixels.get((sy + j) * source.width + sx + i);
            const [x, y] = [dx + i, dy + j];
            if (colour === undefined || x < 0 || y < 0 || x >= canvas.width || y >= canvas.height)
              continue;
            pixels.set(y * canvas.width + x, colour);
          }
      },
    };
    held.set(canvas, context);
    return context;
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return contextOf(this) as unknown as RenderingContext;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the canvas painter's sky", () => {
  it("paints a checker's whole cells of the sky's lattice, the same cells as every painter", () => {
    pixelCanvases();
    // 175%: two device pixels a sky pixel, the lattice shifted one pixel each way.
    const view = { scale: 1.75, width: 12, height: 9, depth: 40, slab: 10 };
    const list: DrawList = { view, pivot: { x: 0, y: 0, rest: true }, quads: [], atRest: true };
    const palette = resolveBlockPalette(decoSilverKit, "night");
    const lamp = palette.colourOf("lamp", undefined);
    expect(lamp).toBeDefined();
    const rects: Backdrop[] = [
      { x: 1, y: 3, width: 8, height: 4, role: "lamp", dither: true, odd: true },
      { x: -3, y: 1, width: 10, height: 2, role: "lamp", dither: true },
      { x: 5, y: -1, width: 6, height: 6, role: "lamp", dither: true, odd: true },
    ];
    for (const rect of rects) {
      const canvas = document.createElement("canvas");
      canvas.width = view.width;
      canvas.height = view.height;
      const context = canvas.getContext("2d") as unknown as CanvasRenderingContext2D & Pixels;
      paintPicture(
        context,
        { list, backdrop: [rect], lights: [] },
        palette,
        textureCache(() => palette),
      );
      let painted = 0;
      for (let y = 0; y < view.height; y++)
        for (let x = 0; x < view.width; x++) {
          const inside =
            x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
          const expected = inside && checkerPaints(rect, 2, x, y);
          expect(context.pixels.get(y * view.width + x) === lamp, `${x}, ${y}`).toBe(expected);
          if (expected) painted += 1;
        }
      expect(painted).toBeGreaterThan(4);
    }
  });
});
