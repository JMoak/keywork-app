import { rm } from "node:fs/promises";
import { join } from "node:path";
import { keyworkClient, type ServerTicket } from "@keywork-app/client";
import type { ProductProfile } from "@keywork-app/product";
import { freePort, spawnChild } from "./child.ts";
import { type FileSeams, recentStore } from "./recents.ts";
import { superviseServer } from "./serve-process.ts";
import { fileSeams, keyworkTickets } from "./system.ts";
import { probeTicket } from "./ticket.ts";
import type { EngineLaunch, NodeServing, WorkspaceClock, WorkspaceSeams } from "./workspace.ts";

export interface LocalServing {
  profile: ProductProfile;
  userData: string;
  engine(): Promise<EngineLaunch>;
  homePath?: string | undefined;
  node?: NodeServing | undefined;
  files?: FileSeams | undefined;
}

export function localWorkspaceSeams(serving: LocalServing): WorkspaceSeams {
  const fetchDocument = (ticket: ServerTicket) => keyworkClient(ticket).document();
  return {
    profile: serving.profile,
    ...(serving.homePath !== undefined && { homePath: serving.homePath }),
    locateTickets: keyworkTickets,
    readText: fileSeams.readText,
    removeFile: (path) => rm(path, { force: true }),
    probeTicket: (ticket) => probeTicket(ticket, fetch),
    fetchDocument,
    supervise: (spec) =>
      superviseServer(spec, {
        spawn: spawnChild,
        delay: sleep,
        freePort,
        fetchDocument,
        platform: process.platform,
        giveUpAfter: sleep,
      }),
    engine: serving.engine,
    recents: recentStore(recentsFileIn(serving.userData), serving.files ?? fileSeams),
    clock: wallClock,
    node: serving.node,
  };
}

export function recentsFileIn(userData: string): string {
  return join(userData, "recents.json");
}

export const wallClock: WorkspaceClock = {
  every: (ms, beat) => {
    let beating = false;
    const timer = setInterval(() => {
      if (beating) return;
      beating = true;
      void beat().finally(() => {
        beating = false;
      });
    }, ms);
    return () => clearInterval(timer);
  },
  wait: (ms) => sleep(ms),
};

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
    function finish(): void {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    }
  });
}
