import { describe, expect, it } from "vitest";
import {
  type Construction,
  type GroundSpec,
  type HouseSpec,
  type ProjectSpec,
  projectStages,
  type RoadGrade,
  type WorkshopSpec,
} from "./kit.ts";
import { kits } from "./kits/index.ts";
import { type Part, topTexel } from "./model.ts";
import { wallsAround } from "./scene.ts";

const plainWorkshop: WorkshopSpec = {
  seed: 3,
  order: 2,
  walls: wallsAround("pz"),
  door: "pz",
  storeys: 2,
  lit: false,
  loft: false,
  delivered: 0,
  chores: 0,
  notes: 0,
  gates: 0,
  ivy: 0,
  boarded: false,
  night: true,
  garland: false,
  banner: 0,
  star: false,
};

describe("what every architecture supplies", () => {
  for (const kit of kits) {
    it(`${kit.id}: paints the workshop in its creature's colour, kept, chores and earnings each in their own place`, () => {
      const plain = fingerprint(kit.workshop(plainWorkshop));
      expect(rolesOf(kit.workshop(plainWorkshop)).some((role) => role.startsWith("hue."))).toBe(
        true,
      );
      for (const change of [
        { storeys: 3 },
        { delivered: 6 },
        { chores: 3 },
        { garland: true },
        { banner: 2 as const },
        { star: true },
        { gates: 2 },
        { boarded: true },
      ] satisfies Partial<WorkshopSpec>[]) {
        expect(
          fingerprint(kit.workshop({ ...plainWorkshop, ...change })),
          JSON.stringify(change),
        ).not.toBe(plain);
      }
    });

    it(`${kit.id}: grades its roads, lights a paved one, rings the bell and turns the sails`, () => {
      const grounds = ([0, 1, 2, 3] as const).map((grade) =>
        fingerprint(kit.ground(groundWith(grade))),
      );
      expect(new Set(grounds).size).toBe(4);
      expect(spritesOf(kit.prop({ kind: "road-lamp", lit: true })).length).toBe(1);
      expect(fingerprint(kit.house(house(true)))).not.toBe(fingerprint(kit.house(house(false))));
      const still = kit.mill({ turning: "still", busy: false });
      const quick = kit.mill({ turning: "quick", busy: true });
      expect(Math.max(...spritesOf(quick).map((sprite) => sprite.sequence.length))).toBeGreaterThan(
        Math.max(...spritesOf(still).map((sprite) => sprite.sequence.length)),
      );
    });

    it(`${kit.id}: builds six project stages, each taller than the last, lit floors when in use`, () => {
      const reaches = projectStages.map((stage) => kit.project(project(stage, true)).reach);
      expect(reaches.slice(1)).toEqual([...reaches.slice(1)].sort((a, b) => a - b));
      expect(new Set(reaches.slice(1)).size).toBe(5);
      for (const stage of projectStages) {
        const lit = kit.project(project(stage, true));
        if (stage !== "shack" || kit.id.startsWith("deco")) {
          expect(fingerprint(lit), stage).not.toBe(fingerprint(kit.project(project(stage, false))));
        }
        expectTexturesFit([
          ...lit.parts,
          ...(lit.crown ?? []).map((crowned) => crowned.part),
          ...(lit.annexes ?? []).flatMap((annex) => annex.parts),
        ]);
      }
    });
  }
});

describe("what a workshop has earned", () => {
  it("shows its banner on a workshop of one storey, in its own colour and then in gold", () => {
    for (const kit of kits) {
      const flying = ([0, 1, 2] as const).map((banner) =>
        paintedBoxes(kit.workshop({ ...plainWorkshop, storeys: 1, banner })),
      );
      expect(new Set(flying).size, kit.id).toBe(3);
    }
  });
});

function project(stage: ProjectSpec["stage"], lit: boolean): ProjectSpec {
  return { stage, seed: 4, order: 5, lit };
}

function house(ringing: boolean): HouseSpec {
  return {
    lit: true,
    bell: ringing ? "ringing" : "still",
    note: false,
    vane: true,
    tree: true,
    smoke: true,
    night: true,
  };
}

function groundWith(grade: RoadGrade): GroundSpec {
  return {
    cx: 0,
    cz: 0,
    worn: undefined,
    roads: {
      north: 0,
      south: grade,
      west: 0,
      east: 0,
      northWest: 0,
      northEast: 0,
      southWest: grade,
      southEast: grade,
    },
    glow: [],
    night: true,
    pooled: true,
    shadow: 0.2,
  };
}

function partsOf(built: Construction): Part[] {
  return [
    ...built.parts,
    ...(built.crown ?? []).map((crowned) => crowned.part),
    ...(built.annexes ?? []).flatMap((annex) => annex.parts),
  ];
}

function fingerprint(built: Construction): string {
  return JSON.stringify(
    partsOf(built).map((part) =>
      "box" in part
        ? {
            ...part.box,
            faces: Object.fromEntries(
              Object.entries(part.box.faces).map(([face, paint]) => [
                face,
                "texture" in paint ? paint.texture.key : paint.fill,
              ]),
            ),
          }
        : { ...part.sprite, frames: part.sprite.frames.map((frame) => frame.key) },
    ),
  );
}

function paintedBoxes(built: Construction): string {
  return JSON.stringify(
    partsOf(built).flatMap((part) =>
      "box" in part
        ? [
            Object.values(part.box.faces).map((paint) =>
              "texture" in paint ? [paint.texture.roles, [...paint.texture.indices]] : paint.fill,
            ),
          ]
        : [],
    ),
  );
}

function rolesOf(built: Construction): string[] {
  return [
    ...new Set(
      partsOf(built).flatMap((part) =>
        "box" in part
          ? Object.values(part.box.faces).flatMap((paint) =>
              "texture" in paint ? paint.texture.roles : [paint.fill],
            )
          : part.sprite.frames.flatMap((frame) => frame.roles),
      ),
    ),
  ];
}

function spritesOf(built: Construction) {
  return partsOf(built).flatMap((part) => ("sprite" in part ? [part.sprite] : []));
}

function expectTexturesFit(parts: readonly Part[]): void {
  for (const part of parts) {
    if (!("box" in part)) continue;
    const { x0, x1, y0, y1, z0, z1, faces } = part.box;
    const sizes: Record<string, readonly [number, number]> = {
      pz: [x1 - x0, y1 - y0],
      nz: [x1 - x0, y1 - y0],
      px: [z1 - z0, y1 - y0],
      nx: [z1 - z0, y1 - y0],
      top: [x1 - x0, (z1 - z0) / topTexel],
    };
    for (const [face, paint] of Object.entries(faces)) {
      if (!("texture" in paint)) continue;
      expect([paint.texture.width, paint.texture.height], face).toEqual(sizes[face]);
      if (paint.sideOn !== undefined)
        expect([paint.sideOn.width, paint.sideOn.height]).toEqual([(x1 - x0) / topTexel, z1 - z0]);
    }
  }
}
