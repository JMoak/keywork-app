import { createHash } from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { mixOklab } from "../../ui/src/theme/oklab.ts";
import { keyworkDay, keyworkNight } from "../../ui/src/theme/themes.ts";
import { installPreview } from "./install.ts";
import { verifiedPair } from "./present.ts";
import { portraits } from "./src/win32/portraits.ts";
import { readerEntry } from "./src/win32/reader.ts";

if (process.platform !== "win32" || process.arch !== "x64") throw new Error("Windows x64 required");
if (Bun.version !== "1.3.14") throw new Error("Use Bun 1.3.14");
const root = realpathSync(import.meta.dir);
const target = join(root, "target");
const source = process.argv[2] ? resolve(process.argv[2]) : join(root, "..", "sidecar");
mkdirSync(target, { recursive: true });
if (realpathSync(target) !== target) throw new Error("Expected a local build directory");
const stage = mkdtempSync(join(target, "native-stage-"));
const output = join(stage, "preview");
try {
  mkdirSync(output);
  const reader = join(output, "stead-reader.exe");
  run([
    process.execPath,
    "build",
    "--compile",
    "--minify",
    "--target=bun",
    "--windows-title=Stead Native",
    "--windows-description=Stead reader",
    readerEntry,
    "--outfile",
    reader,
  ]);
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(reader)) digest.update(chunk);
  for (const name of ["pane-host", "panes-mover"]) {
    const base = `kw-${name}`;
    const asset = `${base + (process.argv[2] ? "-windows-x64" : "")}.exe`;
    copyFileSync(join(source, asset), join(output, `${base}.exe`));
  }
  verifiedPair(output);
  const champagne = "#f3dfae";
  const swatches = [keyworkNight, keyworkDay].flatMap(({ tokens, terminal, appearance }) => [
    appearance === "light" ? tokens.background : mixOklab(tokens.background, tokens.panel, 0.56),
    appearance === "light" ? tokens.text : keyworkDay.tokens.background,
    tokens.panelLift,
    tokens.text,
    tokens.textMid,
    tokens.border,
    tokens.accent,
    appearance === "light" ? terminal.brightCyan : mixOklab(terminal.cyan, terminal.green, 0.4),
    tokens.error,
    terminal.yellow,
    champagne,
    appearance === "light" ? tokens.text : terminal.black,
    terminal.brightBlue,
  ]);
  const art = join(stage, "habitat.bin");
  const palette = swatches.flatMap((hex) => {
    if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error("Unsupported theme token");
    return [...Buffer.from(hex.slice(1), "hex")];
  });
  writeFileSync(
    art,
    Buffer.concat([
      Buffer.from(palette),
      portraits(swatches[0] ?? keyworkNight.tokens.background, keyworkDay.tokens.background),
    ]),
  );
  run(["cargo", "build", "--release", "--locked", "--offline", "--target-dir", stage], {
    STEAD_HABITAT: art,
    STEAD_READER_SHA256: digest.digest("hex"),
  });
  const shell = join(output, "Stead Native.exe");
  renameSync(join(stage, "release", "stead-native.exe"), shell);
  run([shell, "--check", "--sample"]);
  console.log(installPreview(stage));
} finally {
  const previous = join(stage, "previous");
  if (existsSync(previous)) console.warn(`Preserved the prior build at ${previous}`);
  else rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
}

function run(cmd: string[], env: Record<string, string> = {}) {
  const result = Bun.spawnSync(cmd, {
    cwd: root,
    env: { ...process.env, ...env },
    stdout: "inherit",
    stderr: "inherit",
  });
  if (!result.success) throw new Error(`${cmd[0]} build failed (${result.exitCode})`);
}
