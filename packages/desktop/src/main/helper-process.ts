import type { ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

export interface HelperProcess {
  onLine(listener: (line: string) => void): void;
  onClosed(listener: (reason: string) => void): void;
  kill(): void;
}

export function helperProcess(
  child: ChildProcess & { stdout: Readable; stderr: Readable },
): HelperProcess {
  const lines = createInterface({ input: child.stdout });
  const closed = new Set<(reason: string) => void>();
  let ended = false;
  let detail = "";
  const finish = (reason: string): void => {
    if (ended) return;
    ended = true;
    const why = [reason, detail.trim()].filter(Boolean).join(": ");
    for (const listener of closed) listener(why);
  };
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    detail = (detail + chunk).slice(-4096);
  });
  for (const source of [child, child.stdin, child.stdout, child.stderr, lines]) {
    source?.on("error", (error: Error) => finish(error.message));
  }
  child.on("close", (code, signal) => finish(`process ended (${signal ?? code})`));
  return {
    onLine: (listener) => void lines.on("line", listener),
    onClosed: (listener) => void closed.add(listener),
    kill: () => {
      lines.close();
      child.kill();
    },
  };
}
