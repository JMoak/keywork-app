import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  backdropOf,
  drawList,
  figureRectsOf,
  firefliesOf,
  townExtent,
  viewOf,
} from "../../habitat/src/block/index.ts";
import { framedIn } from "../../ui/src/panes/stead/framing.ts";
import { paintTown, type TownFrame, townFrames } from "./blocks.ts";
import { sampleSnapshot } from "./sample.ts";
import { contactBook } from "./town.ts";

function original(frame: TownFrame) {
  const { town, kit, appearance, stage, standing, tick, camera, rest } = frame;
  const { width, room, skyWidth, skyHeight } = stage;
  const quarter = Math.round(rest.angle / (Math.PI / 4));
  const lens = { tight: Math.floor(quarter / 2), corners: quarter % 2 !== 0 };
  const fit = framedIn({ x: 0, y: 0, width, height: room })({
    width: skyWidth,
    height: skyHeight,
    dpr: 1,
    extent: townExtent(town, rest.eye, lens),
  });
  const view = viewOf(town, skyWidth, skyHeight, rest.eye, {
    ...lens,
    scale: fit.scale,
    offset: fit.offset,
  });
  const colours = kit.colours[appearance];
  const list = drawList(town, camera, view, tick, colours.haze, { standing });
  return {
    list,
    backdrop: backdropOf(colours, view),
    lights: firefliesOf(colours, view, list.pivot.y, tick),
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
const shots: [string, number, number, number, number, number][] = [
  ["diagonal", 500, 1000, 0, 0, 1],
  ["retina", 500, 1000, 0, 0, 2],
  ["street", 0, 0, 0, 0, 1],
  ["reverse", 2500, 1000, 0, 0, 1],
  ["quarter", 1500, 1000, 0, 0, 1],
  ["side", 3500, 1000, 0, 0, 1],
  ["turn", 820, 1000, 0, 0, 1],
  ["day", 500, 1000, 1, 1, 1],
  ["lantern", 500, 1000, 3, 0, 1],
  ["single", 500, 1000, 0, 0, 1],
];
if (process.argv.includes("--motion")) {
  for (let i = 0; i <= 32; i++)
    shots.push([`orbit${i}`, 500 + Math.round((1000 * i) / 32), 1000, 0, 0, 1]);
}
for (const [id, turn, lift, style, light, dpr] of shots) {
  const width = 644 * dpr,
    height = 586 * dpr,
    room = 528 * dpr,
    skyWidth = 1074 * dpr,
    skyHeight = 660 * dpr;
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
  const frame = await director(command);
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
  cases.push({ id, scale, dpr, width, height, turn, lift, tick: frame.tick, figures });
}
await Bun.write(join(folder, "cases.json"), JSON.stringify(cases));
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
function run(cmd: string[]) {
  const result = Bun.spawnSync(cmd, { stdout: "inherit", stderr: "inherit" });
  if (result.exitCode !== 0) throw new Error(`Failed ${cmd[0]}`);
}
const binary = join(folder, process.platform === "win32" ? "study.exe" : "study");
run(["rustc", "--edition", "2024", "-O", "study.rs", "-o", binary]);
run([binary, ...packets]);
const electron =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? (await import("electron")).default;
if (typeof electron !== "string") throw new Error("Supply the Electron executable path");
run([electron, resolve("study-electron.cjs"), folder]);
