import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  backdropOf,
  blockScene,
  drawList,
  figureRectsOf,
  firefliesOf,
  floorsFor,
  mapScene,
  townExtent,
  viewOf,
} from "../../habitat/src/block/index.ts";
import { sketchPartnerships, sketchTown, slugOf } from "../../habitat/src/block/testing.ts";
import { framedIn } from "../../ui/src/panes/stead/framing.ts";
import { encodePng } from "../../ui/src/panes/stead/png.ts";
import { paintTown, sampleLands, type TownFrame, townFrames } from "./blocks.ts";
import { sampleSnapshot } from "./sample.ts";
import { contactBook } from "./town.ts";

function original(frame: TownFrame) {
  const { town, kit, appearance, stage, standing, tick, camera } = frame;
  const { width, room, skyWidth, skyHeight } = stage;
  const lens = { orbit: true };
  const fit = framedIn({ x: 0, y: 0, width, height: room })({
    width: skyWidth,
    height: skyHeight,
    dpr: 1,
    extent: townExtent(town, camera.eye, lens),
  });
  const view = viewOf(town, skyWidth, skyHeight, camera.eye, {
    ...lens,
    slab: fit.slab,
    scale: fit.scale,
    step: fit.step,
    pan: fit.pan,
    offset: fit.offset,
  });
  const colours = kit.colours[appearance];
  const list = drawList(town, camera, view, tick, colours.haze, {
    standing,
    now: frame.at,
    focus: frame.focus,
  });
  return {
    list,
    backdrop: backdropOf(colours, view, list),
    lights: firefliesOf(colours, view, list, tick),
  };
}

// This is the renderer comparison for the Windows preview. It uses the same
// frame on both sides, including the cast's solved positions at this instant.
const folder = resolve("target", "town-study");
mkdirSync(join(folder, "profile"), { recursive: true });
const subjects = await contactBook(undefined).read();
const cases = [];
const packets = [];
const epoch = Date.parse("2026-12-16T18:35:00Z");
const moving = townFrames(subjects, sampleSnapshot(1), epoch);
const shots: [string, number, number, number, number, number, number?][] = [
  ["diagonal", 500, 1000, 0, 0, 1],
  ["retina", 500, 1000, 0, 0, 2],
  ["street", 0, 0, 0, 0, 1],
  ["odd-grid", 0, 0, 0, 0, 1.75],
  ["reverse", 2500, 1000, 0, 0, 1],
  ["quarter", 1500, 1000, 0, 0, 1],
  ["side", 3500, 1000, 0, 0, 1],
  ["turn", 820, 1000, 0, 0, 1],
  ["day", 500, 1000, 1, 1, 1],
  ["lantern", 500, 1000, 3, 0, 1],
  ["single", 500, 1000, 0, 0, 1],
  ["silver-night", 0, 0, 0, 0, 1, 3],
  ["silver-day", 0, 0, 0, 1, 1, 3],
  ["rose-night", 0, 0, 1, 0, 1, 3],
  ["five-plots", 0, 0, 0, 0, 1, 5],
  ["map", 0, 0, 0, 0, 1, 3],
  ["strip", 0, 0, 0, 0, 1, 3],
  ["neon-night", 0, 0, 2, 0, 1, 3],
  ["lantern-day", 0, 0, 3, 1, 1, 3],
  ["terraces", 0, 0, 0, 0, 1, 6],
];
if (process.argv.includes("--motion")) {
  for (let i = 0; i <= 32; i++)
    shots.push([`orbit${i}`, 500 + Math.round((1000 * i) / 32), 1000, 0, 0, 1]);
}
for (const [id, turn, lift, style, light, dpr, count] of shots) {
  const width = id === "strip" ? 1188 : count ? 1480 : Math.round(644 * dpr);
  const height = id === "strip" ? 540 : count ? (count === 6 ? 1190 : 900) : Math.round(586 * dpr);
  const room = count ? height : 528 * dpr;
  const skyWidth = count ? width : Math.round(1074 * dpr);
  const skyHeight = count ? height : 660 * dpr;
  const orbit = id.startsWith("orbit");
  const director = orbit
    ? moving
    : townFrames(id === "single" ? subjects.slice(0, 1) : subjects, sampleSnapshot(1), epoch);
  const elapsed = 1500 + (orbit ? Number(id.slice(5)) * 75 : 0);
  const command = [
    width,
    height,
    turn,
    lift,
    0,
    style,
    light,
    elapsed,
    room,
    skyWidth,
    skyHeight,
    (orbit && turn !== 500) || id === "turn" ? 1500 : turn,
    lift,
    1,
    0,
    0,
  ];
  const sample = await director(command);
  const local = count
    ? neighbourhood(sample, count, id === "strip" || count === 6 ? 144 : 345)
    : sample;
  const frame =
    id === "map"
      ? {
          ...local,
          mode: 1,
          standing: undefined,
          town: mapScene({
            town: local.town,
            kit: local.kit,
            appearance: local.appearance,
            lands: sampleLands(),
          }).world,
        }
      : local;
  const picture = original(frame);
  const { scale } = picture.list.view;
  const figures = Array.from(figureRectsOf(picture.list), ([who, r]) => ({
    who,
    x: Math.round(scale * r.x),
    y: Math.round(scale * r.y),
    w: scale * r.width,
    h: scale * r.height,
  }));
  const base = join(folder, id);
  await Bun.write(
    `${base}.json`,
    JSON.stringify({ picture, appearance: frame.appearance, width, height, style }, (_key, v) =>
      v instanceof Uint8Array ? Array.from(v) : v,
    ),
  );
  await Bun.write(`${base}.packet`, paintTown(frame));
  packets.push(`${base}.packet`);
  cases.push({
    id,
    expected: count ?? (id === "single" ? 1 : 3),
    scale,
    dpr,
    width,
    height,
    turn,
    lift,
    tick: frame.tick,
    figures,
  });
}
await Bun.write(join(folder, "cases.json"), JSON.stringify(cases));
const rustOnly = process.argv.includes("--rust-only");
if (!rustOnly) {
  const bundle = await Bun.build({
    entrypoints: ["study-paint.ts"],
    target: "browser",
    format: "iife",
    minify: true,
  });
  if (!bundle.success || !bundle.outputs[0]) throw new Error(bundle.logs.join("\n"));
  await Bun.write(join(folder, "draw.js"), bundle.outputs[0]);
  await Bun.write(
    join(folder, "paint.html"),
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"><script src="draw.js"></script>',
  );
}
function run(cmd: string[]) {
  const result = Bun.spawnSync(cmd, { stdout: "inherit", stderr: "inherit" });
  if (result.exitCode !== 0) throw new Error(`Failed ${cmd[0]}`);
}
const binary = join(folder, process.platform === "win32" ? "study.exe" : "study");
run(["rustc", "--edition", "2024", "-O", "study.rs", "-o", binary]);
run([binary, ...packets]);
if (rustOnly) {
  for (const { id, width, height } of cases) {
    const base = join(folder, id);
    const rgba = new Uint8ClampedArray(await Bun.file(`${base}.rgba`).arrayBuffer());
    await Bun.write(`${base}-rust.png`, encodePng({ width, height, rgba }));
  }
} else {
  const electron =
    process.argv.slice(2).find((arg) => !arg.startsWith("--")) ??
    (await import("electron")).default;
  if (typeof electron !== "string") throw new Error("Supply the Electron executable path");
  run([electron, resolve("study-electron.cjs"), folder, "--noerrdialogs"]);
}

function neighbourhood(frame: TownFrame, count: number, conversations: number): TownFrame {
  const base = sketchTown(count, epoch);
  const skins = ["tessera", "purl", "folio", "cairn", "hush", "folio"];
  const seeds = [6, 3, 0, 1, 4, 5];
  const creatures = Object.fromEntries(
    Object.values(base.creatures).map((creature, i) => [
      creature.slug,
      { ...creature, skin: skins[i], seed: seeds[i] },
    ]),
  );
  const work = base.threads["c00-now"];
  if (!work) throw new Error("Missing study task");
  const threads = { ...base.threads, "c01-now": { ...work, creature: slugOf(1), id: "c01-now" } };
  const landmarks = sketchTown(5, epoch).landmarks.map((mark) => ({
    ...mark,
    creature: slugOf(0),
  }));
  const projects = {
    [slugOf(1)]: [
      { id: "garden", floors: floorsFor(conversations), lit: true, spot: 1, conversations },
    ],
  };
  const town = blockScene(
    { ...base, creatures, threads, landmarks },
    {
      kit: frame.kit,
      appearance: frame.appearance,
      order: Object.keys(creatures),
      now: epoch,
      projects,
      partnerships: sketchPartnerships(count),
      monument: 2,
    },
  ).world;
  return { ...frame, town, standing: undefined };
}
