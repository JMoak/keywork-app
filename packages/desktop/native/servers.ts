// The servers behind the home, one for each project. A call about one conversation goes to the
// server that holds it, so a project's is opened when something there is wanted, and let go once
// nothing is.
import type { Fetch, ServerTicket } from "@keywork-app/client";
import { type Server, serverOf } from "./source.ts";

/** The way to the server of a folder: its ticket, and the identity it must prove. */
export interface Door {
  open(folder: string): Promise<ServerTicket>;
  identity(folder: string): Promise<string>;
  /** Starts it anew, for a folder whose identity changed once it was set up. */
  again(folder: string): Promise<ServerTicket>;
  leave(folder: string): Promise<void>;
}

export interface ProjectServers {
  /** The server of the project in that folder, started when it is not running. */
  reach(root: string): Promise<Server>;
  again(root: string): Promise<Server>;
  /** Lets go of every project that is not needed and that nobody reached for lately. */
  keep(needed: ReadonlySet<string>, now?: number): void;
}

const lingerMs = 60_000;

export function projectServers(door: Door, transport?: Fetch): ProjectServers {
  const reachedAt = new Map<string, number>();
  const reach = (root: string, open: Door["open"]) => {
    reachedAt.set(root, Date.now());
    return serverOf(root, { open, identity: door.identity }, transport);
  };
  return {
    reach: (root) => reach(root, door.open),
    again: (root) => reach(root, door.again),
    keep(needed, now = Date.now()) {
      for (const [root, at] of reachedAt) {
        if (needed.has(root)) reachedAt.set(root, now);
        else if (now - at > lingerMs) {
          reachedAt.delete(root);
          void door.leave(root).catch(() => {});
        }
      }
    },
  };
}
