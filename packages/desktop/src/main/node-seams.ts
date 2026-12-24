import { mkdir, stat, writeFile } from "node:fs/promises";
import { homedir, hostname, userInfo } from "node:os";
import { dirname } from "node:path";
import { spawnChild } from "./child.ts";
import { runsToItsEnd } from "./engine-forward.ts";
import type { NodeConsentSeams, SidecarRun } from "./node-consent.ts";
import { fileSeams } from "./system.ts";

export const nodeInstallPatienceMs = 60_000;
export const nodeVerbPatienceMs = 30_000;

export type ConsentPlace = Required<Pick<NodeConsentSeams, "profile">> &
  Pick<NodeConsentSeams, "userData" | "sidecar" | "folder" | "ask" | "tell"> &
  Partial<NodeConsentSeams>;

/** The consent and update steps on this computer, with the cards left to whoever shows them. */
export function localConsentSeams(place: ConsentPlace): NodeConsentSeams {
  return {
    platform: process.platform,
    machine: hostname(),
    account: userInfo().username,
    exists: (path) =>
      stat(path).then(
        () => true,
        () => false,
      ),
    modifiedAt: (path) =>
      stat(path).then(
        ({ mtimeMs }) => mtimeMs,
        () => undefined,
      ),
    readText: fileSeams.readText,
    writeText: async (path, text) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text, "utf8");
    },
    run: sidecarRunner(nodeInstallPatienceMs),
    now: () => new Date(),
    ...place,
  };
}

/** Runs one verb of the engine and gives up on it after `patienceMs`, save where that would do harm. */
export function sidecarRunner(patienceMs: number): NodeConsentSeams["run"] {
  return async (binary, args, cwd = homedir()): Promise<SidecarRun> => {
    const child = spawnChild(binary, args, cwd);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gaveUp = new Promise<null>((resolve) => {
      if (runsToItsEnd(args)) return;
      timer = setTimeout(() => {
        child.signal("SIGKILL");
        resolve(null);
      }, patienceMs);
    });
    const [code, stdout, stderr] = await Promise.all([
      Promise.race([child.exited, gaveUp]),
      collected(child.stdout),
      collected(child.stderr),
    ]);
    clearTimeout(timer);
    return { code, output: code === 0 || stderr.trim() === "" ? stdout : stderr };
  };
}

async function collected(chunks: AsyncIterable<string>): Promise<string> {
  let text = "";
  for await (const chunk of chunks) text += chunk;
  return text;
}
