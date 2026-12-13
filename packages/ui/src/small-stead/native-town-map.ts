import {
  type Appearance,
  type BlockWorld,
  blockScene,
  type DrawList,
  drawList,
  type Kit,
  rasterizePicture,
  resolveBlockPalette,
  restCamera,
  viewOf,
} from "@keywork-app/habitat/block";
import type { feedPicture } from "./native-feed.ts";
import type { PanelTownProps } from "./town.ts";

type Picture = ReturnType<typeof feedPicture>;

interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

const area = { x: 12, y: 47, width: 300, height: 260 };
const eye = 0.5;

interface Model {
  standing: unknown;
  appearance: Appearance;
  world: BlockWorld;
  views: Map<number, Tile[]>;
}

const cache = new WeakMap<PanelTownProps, Model>();

export function townMap(
  picture: Picture,
  town: PanelTownProps,
  quarter: number,
  now: number,
): void {
  const appearance = town.light ?? (picture.colors.appearance === "light" ? "day" : "night");
  const standing = town.standing?.world();
  let model = cache.get(town);
  if (!model || model.standing !== standing || model.appearance !== appearance) {
    const { world } = blockScene(town.world, {
      kit: town.kit,
      appearance,
      order: town.order,
      projects: town.projects,
      partnerships: town.partnerships,
      temperaments: town.temperaments,
      waiting: town.waiting,
      porch: { quiet: town.quiet !== undefined, note: false },
      ...standing,
      now,
    });
    model = { standing, appearance, world, views: new Map() };
    cache.set(town, model);
  }
  const angle = ((Math.trunc(quarter) % 4) + 4) % 4;
  const tiles = model.views.get(angle) ?? drawTown(model.world, town.kit, appearance, angle);
  model.views.set(angle, tiles);
  sky(picture, town.kit, appearance);
  for (const tile of tiles) picture.fill(tile.x, tile.y, tile.width, tile.height, tile.color);
}

function drawTown(world: BlockWorld, kit: Kit, appearance: Appearance, quarter: number): Tile[] {
  const view = viewOf(world, area.width, area.height, eye, { corners: true, scale: 1 });
  const list = drawList(world, restCamera(quarter, eye, true), view);
  const palette = resolveBlockPalette(kit, appearance);
  for (let pixel = 2; ; pixel++) {
    const fitted = fit(list, pixel);
    const { width, height, rgba } = rasterizePicture(
      { list: fitted, backdrop: [], lights: [] },
      palette,
    );
    const tiles = rectangles(width, height, rgba, pixel);
    if (tiles.length <= 3200) return tiles;
  }
}

function fit(list: DrawList, pixel: number): DrawList {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const {
    matrix: [a, b, c, d, x, y],
    width,
    height,
  } of list.quads) {
    left = Math.min(left, x + Math.min(0, a * width) + Math.min(0, c * height));
    right = Math.max(right, x + Math.max(0, a * width) + Math.max(0, c * height));
    top = Math.min(top, y + Math.min(0, b * width) + Math.min(0, d * height));
    bottom = Math.max(bottom, y + Math.max(0, b * width) + Math.max(0, d * height));
  }
  const width = Math.floor(area.width / pixel);
  const height = Math.floor(area.height / pixel);
  const scale = Math.min((width - 6) / (right - left), (height - 9) / (bottom - top));
  const dx = (width / scale - left - right) / 2;
  const dy = ((height + 3) / scale - top - bottom) / 2;
  return {
    ...list,
    view: { ...list.view, width, height, scale },
    quads: list.quads.map((quad) => {
      const [a, b, c, d, x, y] = quad.matrix;
      return { ...quad, matrix: [a, b, c, d, x + dx, y + dy] };
    }),
  };
}

function rectangles(width: number, height: number, rgba: Uint8ClampedArray, pixel: number): Tile[] {
  const cells = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height);
  const palette = new Map<number, string>();
  const tiles: Tile[] = [];
  const above: (Tile | undefined)[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; ) {
      const start = x;
      const code = cells[y * width + x++];
      while (x < width && cells[y * width + x] === code) x++;
      if (code === undefined || code === cells[0]) continue;
      let color = palette.get(code);
      if (!color) {
        const i = (y * width + start) * 4;
        color =
          "#" +
          [...rgba.subarray(i, i + 3)]
            .map((channel) => channel.toString(16).padStart(2, "0"))
            .join("");
        palette.set(code, color);
      }
      const last = above[start];
      const span = (x - start) * pixel;
      const row = area.y + y * pixel;
      if (last && last.y + last.height === row && last.width === span && last.color === color)
        last.height += pixel;
      else {
        const tile = { x: area.x + start * pixel, y: row, width: span, height: pixel, color };
        tiles.push(tile);
        above[start] = tile;
      }
    }
  }
  return tiles;
}

function sky({ fill, colors }: Picture, kit: Kit, appearance: Appearance): void {
  const { sky, ground, orb, star, night } = kit.colours[appearance];
  const base = sky[0] ?? ground;
  fill(area.x, area.y, area.width, area.height, base);
  for (const [i, color] of sky.entries()) {
    const radius = 133 - i * 19;
    for (let y = -radius; y <= radius; y += 5) {
      const w = Math.floor(Math.sqrt(radius * radius - y * y));
      const left = 162 - w;
      const top = 177 + y;
      if (w && top >= area.y && top + 5 <= area.y + area.height) fill(left, top, w * 2, 5, color);
    }
  }
  if (star && night) {
    for (let i = 0; i < 29; i++) {
      const x = 22 + ((i * 71) % 278),
        y = 58 + ((i * i * 31 + i * 7) % 223);
      fill(x, y, 2, 2, star);
      if (i % 5 === 0) {
        fill(x - 3, y, 8, 2, star);
        fill(x, y - 3, 2, 8, star);
      }
    }
  }
  if (!orb) return;
  for (let r = 22; r >= 10; r -= 6) {
    const color = r === 10 ? orb : colors.mix(base, orb, r === 22 ? 0.06 : 0.12);
    for (let y = -r; y < r; y += 2) {
      const w = Math.round(Math.sqrt(r * r - (y + 1) ** 2));
      fill(50 - w, 81 + y, w * 2, 2, color);
    }
  }
}
