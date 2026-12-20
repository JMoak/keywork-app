import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type Aspect,
  aspects,
  type FigureName,
  figureNames,
} from "../packages/habitat/src/block/figure-art.ts";
import { readSheets, type Sheet, type SheetEntry } from "./import-skins.ts";
import { repoRoot } from "./lib/repo-files.ts";

export const figureTurnsFile = join(repoRoot, "packages/habitat/src/block/figure-turns.ts");
const figurePosesFile = join(repoRoot, "packages/habitat/src/block/figure-poses.ts");
export const turnsSheet = "turns.json";

export type Drawn = Readonly<
  Partial<Record<string, Readonly<Partial<Record<Aspect, readonly string[]>>>>>
>;

export type WorldTurns = Record<FigureName, string[][]>;

export async function importFigures(directory: string, drawnFile?: string): Promise<WorldTurns> {
  const [poses, second, sheet] = await readSheets(directory);
  if (!poses || !second || !sheet) throw new Error("Missing Stead World sheets");
  const drawn =
    drawnFile === undefined ? {} : (JSON.parse(await readFile(drawnFile, "utf8")) as Drawn);
  const turns = Object.fromEntries(
    figureNames.map((name) => {
      const entry = sheet[name];
      if (entry === undefined) throw new Error(`the sheet has no ${name}`);
      return [name, worldTurns(name, entry, drawn)];
    }),
  ) as WorldTurns;
  await writeFile(figureTurnsFile, turnsModule(turns, sheet));
  await writeFile(figurePosesFile, posesModule([poses, second]));
  execFileSync(
    process.execPath,
    ["x", "biome", "format", "--write", figureTurnsFile, figurePosesFile],
    {
      cwd: repoRoot,
      stdio: "ignore",
      windowsHide: true,
    },
  );
  return turns;
}

export function posesModule(sheets: readonly Sheet[]): string {
  const poses = Object.fromEntries(
    figureNames.map((name) => [
      name,
      sheets.map((sheet) => {
        const pose = sheet[name];
        if (pose?.frames.length !== 12) throw new Error(`Missing poses for ${name}`);
        const fixed = Object.fromEntries(
          Object.entries(pose.fixed).map(([glyph, colour]) => [
            glyph,
            Number.parseInt(colour.slice(1), 16),
          ]),
        );
        return { fixed, frames: pose.frames };
      }),
    ]),
  );
  return [
    "// Written by scripts/import-figures.ts from poses.json and poses-b.json.",
    'import type { FigureName } from "./figure-art.ts";',
    "",
    "interface PoseSheet { fixed: Readonly<Record<string, number>>; frames: readonly (readonly string[])[] }",
    `export const poseSheets: Record<FigureName, readonly PoseSheet[]> = ${JSON.stringify(poses)};`,
    "",
  ].join("\n");
}

export function worldTurns(name: FigureName, entry: SheetEntry, drawn: Drawn = {}): string[][] {
  if (entry.frames.length !== aspects.length) {
    throw new Error(`${name} turns through ${entry.frames.length} frames, not ${aspects.length}`);
  }
  return aspects.map((aspect, at) => [...(drawn[name]?.[aspect] ?? entry.frames[at] ?? [])]);
}

export function turnsModule(turns: WorldTurns, sheet: Sheet): string {
  const fixed = Object.fromEntries(
    figureNames.flatMap((name) =>
      Object.entries(sheet[name]?.fixed ?? {}).map(([glyph, colour]) => [
        `fixed.${name}.${glyph}`,
        Number.parseInt(colour.slice(1), 16),
      ]),
    ),
  );
  const figures = figureNames
    .map((name) => {
      const views = turns[name]
        .map((rows, at) => `    // ${aspects[at]}\n    ${JSON.stringify(rows)},`)
        .join("\n");
      return `  ${name}: [\n${views}\n  ],`;
    })
    .join("\n");
  return [
    "// Written by scripts/import-figures.ts from the Stead World sheet's turns; change the art and run it again.",
    `export const figureFixed: Readonly<Record<string, number>> = ${JSON.stringify(fixed)};`,
    "",
    "export const figureTurns: Readonly<Record<string, readonly (readonly string[])[]>> = {",
    figures,
    "};",
    "",
  ].join("\n");
}

if (import.meta.main) {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [directory, drawnFile] = positionals;
  if (directory === undefined) {
    console.error(
      "usage: bun scripts/import-figures.ts <folder holding turns.json> [drawings.json]\n" +
        '  drawings.json holds full-resolution drawings to use as they are: { "beaver": { "front": ["..o..", …] } }',
    );
    process.exit(2);
  }
  const turns = await importFigures(directory, drawnFile);
  for (const name of figureNames) {
    const sizes = turns[name].map((rows) => `${rows[0]?.length ?? 0}x${rows.length}`);
    console.log(`${name}: ${sizes.join(" ")}`);
  }
  console.log(`${aspects.length} directions each, written to ${figureTurnsFile}`);
}
