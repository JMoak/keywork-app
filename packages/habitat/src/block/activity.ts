import { type BlockWorld, type Box, type FacePaint, sides, tickMs } from "./model.ts";
import { type IndexedTexture, roleLimit, sealTexture, washedRole } from "./texture.ts";

export function windowFades() {
  let previous: BlockWorld | undefined;
  let started = 0;
  let pending: WindowChange[] = [];
  let held: BlockWorld | undefined;
  let step = 0;
  return {
    frame(world: BlockWorld, now: number, reduced: boolean) {
      if (reduced || world.mapFront) {
        pending = [];
        held = undefined;
        previous = world;
        return world;
      }
      if (world !== previous) {
        held = undefined;
        const changes =
          previous &&
          world.cells !== previous.cells &&
          world.illumination?.night === previous.illumination?.night &&
          previous.street?.style === world.street?.style
            ? changedPanes(previous, world)
            : [];
        if (changes.length) {
          started = now;
          pending = changes;
          step = 0;
        } else if (previous?.cells !== world.cells) pending = [];
        previous = world;
      }
      if (!pending.length || !world.illumination) return world;
      const at = 1 + Math.floor(Math.max(0, now - started) / tickMs);
      if (at >= 4) {
        held = undefined;
        pending = [];
        return world;
      }
      if (step === at && held) return held;
      const surfaces = new Map(world.illumination.surfaces);
      for (const { box, before } of pending) {
        const target = surfaces.get(box) ?? box;
        const faces = { ...target.faces };
        for (const side of sides) {
          const paint = faces[side],
            old = before.faces[side];
          if (paint && old) faces[side] = fadedPanes(old, paint, at);
        }
        surfaces.set(box, { ...target, faces });
      }
      step = at;
      held = { ...world, illumination: { ...world.illumination, surfaces } };
      return held;
    },
    active: () => pending.length > 0,
  };
}

interface WindowChange {
  readonly box: Box;
  readonly before: Box;
}

function changedPanes(previous: BlockWorld, world: BlockWorld): WindowChange[] {
  const old = facades(previous);
  const changes: WindowChange[] = [];
  for (const [key, box] of facades(world)) {
    const before = old.get(key);
    if (!before || !sides.some((side) => changed(before.faces[side], box.faces[side]))) continue;
    changes.push({ box, before: previous.illumination?.surfaces.get(before) ?? before });
  }
  return changes;
}

function facades(world: BlockWorld) {
  const boxes = new Map<string, Box>();
  for (const cell of world.cells)
    for (const item of cell.items)
      for (const part of item.parts) {
        if (!("box" in part)) continue;
        const { x0, x1, z0, z1, y0, y1 } = part.box;
        boxes.set(`${item.what}|${item.ramp}|${x0},${x1},${z0},${z1},${y0},${y1}`, part.box);
      }
  return boxes;
}

function changed(a: FacePaint | undefined, b: FacePaint | undefined) {
  if (!a || !b || !("texture" in a) || !("texture" in b) || a.texture.key === b.texture.key)
    return false;
  return a.texture.roles.some(warm) || b.texture.roles.some(warm);
}
function warm(role: string) {
  return role === "lamp" || role === "lampHi" || role === "glow.l" || role === "glow.h";
}
function fadedPanes(old: FacePaint, paint: FacePaint, step: number): FacePaint {
  if (!("texture" in paint) || !("texture" in old)) return paint;
  const from = old.texture,
    to = paint.texture;
  if (from.width !== to.width || from.height !== to.height || from.key === to.key) return paint;
  const roles = [...to.roles];
  const indices = to.indices.slice();
  let changed = false;
  for (let i = 0; i < indices.length; i++) {
    const a = baseRole(from, i),
      b = baseRole(to, i);
    if (!a || !b || warm(a) === warm(b) || (!glass(a) && !glass(b))) continue;
    const lit = warm(a) ? a : b;
    const share = warm(a) ? 4 - step : step;
    const threshold = ((i % to.width) % 2) * 2 + (Math.floor(i / to.width) % 2);
    const role = washedRole("glass", lit, (share + (threshold < share ? 0.65 : -0.65)) / 4);
    let index = roles.indexOf(role) + 1;
    if (!index && roles.length < roleLimit) index = roles.push(role);
    if (index) {
      indices[i] = index;
      changed = true;
    }
  }
  return changed ? { texture: sealTexture(to.width, to.height, indices, roles, to.marks) } : paint;
}
function baseRole(texture: IndexedTexture, index: number) {
  return texture.roles[(texture.indices[index] ?? 0) - 1]?.split("~")[0];
}
function glass(role: string) {
  return role === "glass" || role === "glint";
}
