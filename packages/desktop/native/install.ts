import { existsSync, lstatSync, readdirSync, renameSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";

const programs = new Set([
  "kw-pane-host.exe",
  "kw-panes-mover.exe",
  "stead-reader.exe",
  "Stead Native.exe",
]);

export function installPreview(stage: string, move = moveDirectory) {
  const destination = join(dirname(stage), "preview");
  const next = join(stage, "preview");
  const previous = join(stage, "previous");
  const old = existsSync(destination) ? programsIn(destination) : undefined;
  if (programsIn(next).length !== programs.size) throw new Error("Incomplete preview");
  if (old) move(destination, previous);
  try {
    move(next, destination);
  } catch (error) {
    if (old) move(previous, destination);
    throw error;
  }
  if (old) {
    for (const name of old) unlinkSync(join(previous, name));
    rmdirSync(previous);
  }
  return destination;
}

function programsIn(directory: string) {
  if (!lstatSync(directory).isDirectory())
    throw new Error(`Expected a preview directory at ${directory}`);
  const entries = readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (!programs.has(entry.name) || !entry.isFile())
      throw new Error(`Unexpected file in preview, leaving it untouched: ${entry.name}`);
  }
  return entries.map((entry) => entry.name);
}

function moveDirectory(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return renameSync(from, to);
    } catch (error) {
      if (
        attempt === 5 ||
        !["EPERM", "EBUSY", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")
      )
        throw error;
      Bun.sleepSync(100 * (attempt + 1));
    }
  }
}
