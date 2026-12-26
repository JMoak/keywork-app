// The engine beside this reader, as it was when it last opened the home. While it is that very file,
// the window goes straight in; the whole check and its cards come back as soon as anything is off.
import { stat } from "node:fs/promises";
import type { FileSeams } from "../src/main/recents.ts";

export interface Readied {
  /** The engine beside the reader is the one that last opened the home. */
  same(): Promise<boolean>;
  keep(): Promise<void>;
  forget(): Promise<void>;
}

export function readiedEngine(
  file: string,
  engine: string,
  files: Pick<FileSeams, "readText" | "writeText">,
  mark: (engine: string) => Promise<string | undefined> = markOf,
): Readied {
  const write = (text: string) => files.writeText(file, `${text}\n`).catch(() => {});
  return {
    async same() {
      const now = await mark(engine);
      if (now === undefined) return false;
      const kept = await files.readText(file).catch(() => undefined);
      return kept?.trim() === now;
    },
    async keep() {
      const now = await mark(engine);
      if (now !== undefined) await write(now);
    },
    forget: () => write(""),
  };
}

/**
 * Opens at once with the engine that was ready last time; otherwise, and when that fails, makes ready.
 * Making ready answers `false` while the engine beside the reader has not taken over from an older
 * one that runs: then nothing is kept, and the next start makes ready and asks again.
 */
export async function openReadied<T>(
  readied: Readied,
  prepare: () => Promise<unknown>,
  open: () => Promise<T>,
): Promise<T> {
  if (await readied.same()) {
    try {
      return await open();
    } catch {
      await readied.forget();
    }
  }
  const settled = await prepare();
  const opened = await open();
  if (settled !== false) await readied.keep();
  return opened;
}

/** A setup writes a new file, so its size and time tell one engine from the next. */
function markOf(engine: string): Promise<string | undefined> {
  return stat(engine).then(
    ({ size, mtimeMs }) => `${size} ${Math.round(mtimeMs)}`,
    () => undefined,
  );
}
