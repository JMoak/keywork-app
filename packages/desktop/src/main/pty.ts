import { posix, win32 } from "node:path";
import type { PtyExit, PtyOpened, PtyOpenRequest } from "../shared/channels.ts";
import { treeKillCommand } from "./serve-process.ts";
import { spawnsThroughShell } from "./system.ts";

export interface PtyHost {
  open(request: PtyOpenRequest, owner: number, sink: PtySink): Promise<PtyOpened>;
  write(owner: number, id: number, data: string): void;
  resize(owner: number, id: number, cols: number, rows: number): void;
  close(owner: number, id: number): void;
  running(owner: number, id: number): Promise<readonly string[]>;
  closeOwned(owner: number): void;
  closeAll(): void;
}

export interface PtySink {
  data(id: number, bytes: Uint8Array): void;
  exit(exit: PtyExit): void;
}

export interface PtyProcess {
  readonly pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(listener: (data: string) => void): void;
  onExit(listener: (exit: { exitCode: number; signal?: number | undefined }) => void): void;
}

export interface PtyLaunch {
  file: string;
  args: readonly string[];
  cwd: string;
  cols: number;
  rows: number;
  env: Record<string, string>;
}

export interface PtySeams {
  spawn(launch: PtyLaunch): PtyProcess;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  exists(path: string): boolean;
  keyworkBinary(): Promise<string>;
  secretsFor(workspace: string): readonly string[];
  treeKill(pid: number): void;
  listProcesses?: (() => Promise<string>) | undefined;
  schedule?: ((flush: () => void) => void) | undefined;
}

export const batchLimitBytes = 4096;

export function ptyHost(seams: PtySeams): PtyHost {
  const held = new Map<number, { process: PtyProcess; owner: number }>();
  const ids = idMinter();
  const ownedBy = (owner: number, id: number): PtyProcess | undefined => {
    const entry = held.get(id);
    return entry?.owner === owner ? entry.process : undefined;
  };
  return {
    open: async (request, owner, sink) => {
      const id = ids.next();
      const launch = await launchFor(request, seams);
      const process = seams.spawn(launch);
      const batch = chunkBatcher((text) => sink.data(id, encoder.encode(text)), {
        limit: batchLimitBytes,
        schedule: seams.schedule ?? nextTick,
      });
      process.onData(batch.push);
      process.onExit((exit) => {
        batch.flush();
        held.delete(id);
        sink.exit({ id, exitCode: exit.exitCode, signal: exit.signal });
      });
      held.set(id, { process, owner });
      return { id, title: titleOf(launch, request) };
    },
    write: (owner, id, data) => unlessItEnded(() => ownedBy(owner, id)?.write(data)),
    resize: (owner, id, cols, rows) => {
      if (cols > 0 && rows > 0) unlessItEnded(() => ownedBy(owner, id)?.resize(cols, rows));
    },
    close: (owner, id) => {
      const process = ownedBy(owner, id);
      if (process === undefined) return;
      held.delete(id);
      end(process, seams);
    },
    running: async (owner, id) => {
      const process = ownedBy(owner, id);
      const listing = await seams.listProcesses?.().catch(() => undefined);
      return process === undefined || listing === undefined
        ? []
        : programsUnder(process.pid, listing);
    },
    closeOwned: (owner) => {
      for (const [id, entry] of [...held]) {
        if (entry.owner !== owner) continue;
        held.delete(id);
        end(entry.process, seams);
      }
    },
    closeAll: () => {
      for (const entry of held.values()) end(entry.process, seams);
      held.clear();
    },
  };
}

export async function launchFor(request: PtyOpenRequest, seams: PtySeams): Promise<PtyLaunch> {
  const env = scrubEnv(seams.env, seams.secretsFor(request.workspace), seams.platform);
  const program =
    request.program === "keywork"
      ? commandLine(await seams.keyworkBinary(), request.args, seams.platform, env)
      : commandLine(
          defaultShell(seams.platform, env, seams.exists),
          request.args,
          seams.platform,
          env,
        );
  return { ...program, cwd: request.workspace, cols: request.cols, rows: request.rows, env };
}

export function defaultShell(
  platform: NodeJS.Platform,
  env: Record<string, string>,
  exists: (path: string) => boolean,
): string {
  if (platform !== "win32") return env.SHELL ?? "/bin/sh";
  return (
    findOnPath("pwsh.exe", env, exists, platform) ??
    findOnPath("powershell.exe", env, exists, platform) ??
    env.COMSPEC ??
    "cmd.exe"
  );
}

export function findOnPath(
  name: string,
  env: Record<string, string>,
  exists: (path: string) => boolean,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const paths = platform === "win32" ? win32 : posix;
  const path = env.PATH ?? env.Path ?? "";
  for (const dir of path.split(paths.delimiter)) {
    if (dir === "") continue;
    const candidate = paths.join(dir, name);
    if (exists(candidate)) return candidate;
  }
  return undefined;
}

export function commandLine(
  binary: string,
  args: readonly string[],
  platform: NodeJS.Platform,
  env: Record<string, string>,
): { file: string; args: readonly string[] } {
  if (!spawnsThroughShell(binary, platform)) return { file: binary, args };
  return { file: env.COMSPEC ?? "cmd.exe", args: ["/d", "/c", binary, ...args] };
}

export function scrubEnv(
  env: NodeJS.ProcessEnv,
  secrets: readonly string[],
  platform: NodeJS.Platform,
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (
      value === undefined ||
      namesASecret(name) ||
      secrets.some((s) => s !== "" && value.includes(s))
    ) {
      continue;
    }
    clean[name] = value;
  }
  clean.TERM_PROGRAM = "keywork-app";
  if (platform !== "win32") {
    clean.TERM = "xterm-256color";
    clean.COLORTERM = "truecolor";
  }
  return clean;
}

export interface ChunkBatcher {
  push(text: string): void;
  flush(): void;
}

export function chunkBatcher(
  emit: (text: string) => void,
  options: { limit: number; schedule: (flush: () => void) => void },
): ChunkBatcher {
  let pending: string[] = [];
  let size = 0;
  let scheduled = false;
  const flush = (): void => {
    scheduled = false;
    if (pending.length === 0) return;
    const text = pending.join("");
    pending = [];
    size = 0;
    emit(text);
  };
  return {
    push: (text) => {
      pending.push(text);
      size += text.length;
      if (size >= options.limit) {
        flush();
        return;
      }
      if (scheduled) return;
      scheduled = true;
      options.schedule(flush);
    },
    flush,
  };
}

export function idMinter(): { next(): number } {
  let last = 0;
  return { next: () => ++last };
}

export function processListing(platform: NodeJS.Platform): {
  command: string;
  args: string[];
} {
  return platform === "win32"
    ? {
        command: "powershell.exe",
        args: [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.Name)" }',
        ],
      }
    : { command: "ps", args: ["-A", "-o", "pid=,ppid=,comm="] };
}

export function programsUnder(pid: number, listing: string): string[] {
  return listing.split("\n").flatMap((line) => {
    const [, , parent, program] = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/) ?? [];
    return Number(parent) === pid && program !== undefined ? [programName(program)] : [];
  });
}

export function windowsTreeKill(pid: number, run: (command: string, args: string[]) => void): void {
  const kill = treeKillCommand(pid, "win32");
  if (kill !== undefined) run(kill.command, kill.args);
}

const encoder = new TextEncoder();

function programName(program: string): string {
  return (program.replace(/\\/g, "/").split("/").at(-1) ?? program).replace(/\.exe$/i, "");
}

function namesASecret(name: string): boolean {
  return /^KEYWORK_.*(TOKEN|SECRET)/i.test(name);
}

function titleOf(launch: PtyLaunch, request: PtyOpenRequest): string {
  if (request.program === "keywork") return ["keywork", ...request.args].join(" ");
  const file = launch.file.replace(/\\/g, "/").split("/").at(-1) ?? launch.file;
  return file.replace(/\.exe$/i, "");
}

// On Windows node-pty reports a program's exit up to a second after it ends, and a resize in
// between throws; uncaught in the main process that stops the whole app behind an error box.
function unlessItEnded(act: () => void): void {
  try {
    act();
  } catch {}
}

function end(process: PtyProcess, seams: PtySeams): void {
  process.kill();
  if (seams.platform === "win32") seams.treeKill(process.pid);
}

function nextTick(flush: () => void): void {
  setTimeout(flush, batchFrameMs);
}

const batchFrameMs = 8;
