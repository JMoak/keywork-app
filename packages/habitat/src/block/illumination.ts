import {
  along,
  type Box,
  type Cell,
  type Emitter,
  type FaceKey,
  type FacePaint,
  type Item,
  sides,
} from "./model.ts";
import { type IndexedTexture, type Role, roleLimit, sealTexture, washedRole } from "./texture.ts";

export interface Illumination {
  readonly lamps: readonly Emitter[];
  readonly night: boolean;
  readonly surfaces: ReadonlyMap<Box, Box>;
}

export function illuminate(cells: readonly Cell[], night: boolean): Illumination {
  const lamps = cells.flatMap((cell) => cell.items.flatMap(sources));
  const surfaces = new Map<Box, Box>();
  for (const cell of cells) {
    const boxes = [
      ...cell.ground,
      ...cell.items.flatMap((item) =>
        item.parts.flatMap((part) => ("box" in part ? [part.box] : [])),
      ),
    ];
    for (const box of boxes) {
      const near = lamps.filter(
        (lamp) =>
          lamp.x + lamp.reach > box.x0 &&
          lamp.x - lamp.reach < box.x1 &&
          lamp.z + lamp.reach > box.z0 &&
          lamp.z - lamp.reach < box.z1 &&
          lamp.y - lamp.reach < box.y1 &&
          lamp.y + lamp.reach > box.y0,
      );
      if (night && !near.length) continue;
      const faces = { ...box.faces };
      for (const side of [...sides, "top"] as const) {
        const paint = faces[side];
        if (!paint || !("texture" in paint)) continue;
        const lights = near.flatMap((lamp) => facing(box, side, lamp));
        const sun = !night && box.y1 > 0 && side !== "top";
        if (lights.length || sun) faces[side] = litPaint(paint, lights, side, night, sun);
      }
      surfaces.set(box, { ...box, faces });
    }
  }
  return { lamps, night, surfaces };
}

export interface Pool {
  readonly u: number;
  readonly v: number;
  readonly radius: number;
  readonly strength: number;
  readonly colour: Role;
}

export function poolAt(lights: readonly Pool[], u: number, v: number, night: boolean) {
  let intensity = 0;
  let colour = "lamp";
  for (const light of lights) {
    const r2 = ((u - light.u) ** 2 + (v - light.v) ** 2) / light.radius ** 2;
    if (r2 >= 1) continue;
    const weight = light.strength * (1 - r2) ** 2;
    if (weight <= intensity) continue;
    intensity = weight;
    colour = light.colour;
  }
  const threshold = bayer[(Math.floor(u) & 3) + (Math.floor(v) & 3) * 4] ?? 0;
  const step = Math.floor(intensity * 14 + (threshold + 0.5) / 16);
  return step ? { colour, alpha: step * (night ? 0.07 : 0.014) } : undefined;
}

const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const lanternHalo = { reach: 36, strength: 0.83 };

function sources(item: Item): Emitter[] {
  const lights: Emitter[] = [...(item.lights ?? [])];
  for (const part of item.parts) {
    if ("sprite" in part) {
      const { x, y, z, halo, top } = part.sprite;
      if (halo) lights.push({ x, y: y - top - halo, z, colour: "lamp", ...lanternHalo });
      continue;
    }
    const { box } = part;
    for (const side of sides) {
      const face = box.faces[side];
      if (!face || !("texture" in face)) continue;
      const { indices, roles, width } = face.texture;
      const lit = roles.map((role) => role === "lamp" || role === "glow.l" || role === "glow.b");
      if (!lit.some(Boolean)) continue;
      const panes: { u: number; v: number }[] = [];
      for (let i = 0; i < indices.length; i++) {
        const index = (indices[i] ?? 0) - 1;
        if (!lit[index]) continue;
        const u = i % width,
          v = Math.floor(i / width);
        if (panes.some((pane) => Math.abs(pane.u - u) < 4 && Math.abs(pane.v - v) < 5)) continue;
        panes.push({ u, v });
        const door = roles[index] === "glow.b";
        const colour = door && item.ramp ? `glow.l#${item.ramp}` : "lamp";
        lights.push({
          ...along(box, side, u + 1, 1),
          y: box.y1 - v - 1.5,
          colour,
          ...(door ? lanternHalo : { reach: 14, strength: 0.42 }),
        });
      }
    }
  }
  return lights;
}

function facing(box: Box, side: FaceKey, lamp: Emitter): Pool[] {
  const { x, y, z, reach, colour, strength } = lamp;
  const { x0, x1, y1, z0, z1 } = box;
  const [u, v, d] =
    side === "top"
      ? [x - x0, z - z0, y - y1]
      : side === "pz"
        ? [x - x0, y1 - y, z - z1]
        : side === "nz"
          ? [x1 - x, y1 - y, z0 - z]
          : side === "px"
            ? [z1 - z, y1 - y, x - x1]
            : [z - z0, y1 - y, x0 - x];
  if (d < 0 || d >= reach) return [];
  const ground = side === "top";
  const radius = (ground ? 0.8 : 0.63) * Math.sqrt(reach ** 2 - d ** 2);
  const weight = strength * (ground ? 1 : 0.74) * (1 - (d / reach) ** 2);
  return [{ u, v, radius, colour, strength: weight }];
}

function sunlight(source: IndexedTexture, i: number, base: Role) {
  if (base === "glass" || base === "glint" || base.startsWith("hue.")) return 0;
  const { width, indices, roles } = source;
  const roleAt = (n: number) => roles[(indices[n] ?? 0) - 1];
  const left = i % width === 0 || roleAt(i - 1) === "ink";
  const top = i < width || roleAt(i - width) === "ink";
  if (base.startsWith("trim") || base === "stone")
    return top || left ? 0.76 : roleAt(i - width) !== base ? 0.47 : 0;
  if (base === "plaster" || base === "slate" || base === "wood") return top || left ? 0.43 : 0;
  return 0;
}

// Lit textures, kept by what they are lit from: the town's scene is built again whenever what a
// creature does changes, and most of its faces and lamps have not. A texture's key names its
// pixels and roles; the lit one is the same whatever marks it carries, so those are its own.
const litTextures = new Map<string, Pick<IndexedTexture, "key" | "indices" | "roles">>();
const litLimit = 4096;

function litPaint(
  paint: Extract<FacePaint, { texture: IndexedTexture }>,
  lights: Pool[],
  side: FaceKey,
  night: boolean,
  sun: boolean,
): FacePaint {
  const from = [
    night ? 1 : 0,
    sun ? 1 : 0,
    ...lights.flatMap(({ u, v, radius, strength, colour }) => [u, v, radius, strength, colour]),
  ].join(",");
  const lit = (source: IndexedTexture, du: number, dv: number): IndexedTexture => {
    const key = `${source.key}@${du},${dv},${from}`;
    let held = litTextures.get(key);
    if (held) {
      litTextures.delete(key);
      litTextures.set(key, held);
    } else {
      const { indices, roles, key: litKey } = tinted(source, du, dv, lights, night, sun);
      held = { key: litKey, indices, roles };
      litTextures.set(key, held);
      for (const old of litTextures.keys()) {
        if (litTextures.size <= litLimit) break;
        litTextures.delete(old);
      }
    }
    if (held.key === source.key) return source;
    return {
      ...(source.marks?.length ? { marks: source.marks } : {}),
      key: held.key,
      width: source.width,
      height: source.height,
      indices: held.indices,
      roles: held.roles,
    };
  };
  return {
    texture: lit(paint.texture, 1, side === "top" ? 2 : 1),
    ...(paint.sideOn ? { sideOn: lit(paint.sideOn, 2, 1) } : {}),
  };
}

function tinted(
  source: IndexedTexture,
  du: number,
  dv: number,
  lights: Pool[],
  night: boolean,
  sun: boolean,
): IndexedTexture {
  const roles = [...source.roles];
  const indices = source.indices.slice();
  const palette = new Map(roles.map((role, i) => [role, i + 1]));
  for (let i = 0; i < indices.length; i++) {
    const base = roles[(indices[i] ?? 0) - 1];
    if (!base || base === "ink" || base === "lamp" || base === "lampHi" || base.startsWith("glow."))
      continue;
    const light = poolAt(
      lights,
      ((i % source.width) + 0.5) * du,
      (Math.floor(i / source.width) + 0.5) * dv,
      night,
    );
    const edge = sun ? sunlight(source, i, base) : 0;
    if (!light && !edge) continue;
    const role = edge
      ? washedRole(base, "sunEdge", edge)
      : light
        ? washedRole(base, light.colour, light.alpha)
        : base;
    let index = palette.get(role);
    if (!index) {
      if (roles.length >= roleLimit) continue;
      index = roles.push(role);
      palette.set(role, index);
    }
    indices[i] = index;
  }
  return roles.length === source.roles.length
    ? source
    : sealTexture(source.width, source.height, indices, roles, source.marks);
}
