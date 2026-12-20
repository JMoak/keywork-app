import type { MainFault } from "../shared/channels.ts";

export type { MainFault };

export type FaultEvent = "uncaughtException" | "unhandledRejection";

export interface FaultSeams {
  // Electron shows its blocking error box only while it holds the one listener for uncaught
  // exceptions, so holding one here is what keeps the box off the keeper's desktop.
  on(event: FaultEvent, listener: (cause: unknown) => void): unknown;
  logPath(): string;
  append(path: string, text: string): void;
  tell(fault: MainFault): void;
  now(): number;
}

export interface MainFaults {
  log(kind: string, cause: unknown): void;
  report(kind: string, cause: unknown): void;
  standing(): MainFault | undefined;
  putAway(): void;
}

export const faultLogName = "errors.log";

export function catchMainFaults(seams: FaultSeams): MainFaults {
  let standing: MainFault | undefined;

  const log = (kind: string, cause: unknown) => {
    const at = new Date(seams.now()).toISOString();
    const logPath = attempted(seams.logPath) ?? "";
    attempted(() => seams.append(logPath, `${at} ${kind}\n${detailOf(cause)}\n\n`));
    return { at, logPath };
  };

  const caught = (kind: string, cause: unknown): void => {
    const { at, logPath } = log(kind, cause);
    standing = { at, message: oneLine(cause), logPath, count: (standing?.count ?? 0) + 1 };
    const told = standing;
    attempted(() => seams.tell(told));
  };

  seams.on("uncaughtException", (cause) => caught("uncaught error", cause));
  seams.on("unhandledRejection", (cause) => caught("unhandled rejection", cause));

  return {
    log,
    report: caught,
    standing: () => standing,
    putAway: () => {
      standing = undefined;
    },
  };
}

export const longestFaultLine = 240;

function oneLine(cause: unknown): string {
  const said = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
  const first = said.split(/\r?\n/).find((line) => line.trim() !== "") ?? "an error with no words";
  const flat = first.trim();
  return flat.length > longestFaultLine ? `${flat.slice(0, longestFaultLine - 1)}…` : flat;
}

function detailOf(cause: unknown): string {
  if (cause instanceof Error) return cause.stack ?? `${cause.name}: ${cause.message}`;
  return attempted(() => JSON.stringify(cause)) ?? String(cause);
}

// A fault while handling a fault would end the process, so nothing here may throw.
function attempted<Result>(run: () => Result): Result | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}
