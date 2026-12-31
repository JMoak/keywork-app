// What the creatures do, whichever server they do it on, for the town to play: the open
// conversation tells it for itself, and every other job through the stream of its server.
import { hasReplyText, toolSubject } from "@keywork-app/client";
import type { BusEnvelope } from "@keywork-app/protocol";
import { sleep } from "../src/main/local-workspaces.ts";
import type { Tool } from "./doings.ts";
import type { ProjectServers } from "./servers.ts";
import type { Hearing } from "./talk.ts";

export interface Worker {
  /** The creature's key in the town. */
  readonly key: string;
  /** The program whose plan pays for its replies. */
  readonly plan?: string | undefined;
}

const heardTypes: ReadonlySet<string> = new Set([
  "turn.started",
  "turn.completed",
  "turn.interrupted",
  "tool.started",
  "tool.finished",
]);

export function isHeard({ type }: BusEnvelope) {
  return heardTypes.has(type);
}

/** Turns the events of any conversation into what the town hears of the creature that has it. */
export function ear(hearing: Hearing) {
  const steps = new Map<string, Map<string, Tool>>();

  return (worker: Worker, event: BusEnvelope) => {
    const { key, plan } = worker;
    const running = steps.get(event.sessionId) ?? new Map<string, Tool>();
    steps.set(event.sessionId, running);
    switch (event.type) {
      case "turn.started": {
        const { origin } = event.payload;
        if (origin && origin.kind !== "keeper") hearing.begun(key);
        // His own words were heard when he sent them from here.
        else if (!hearing.turns.has(key)) hearing.sent(key);
        return;
      }
      case "tool.started": {
        const { callId, name, arguments: given } = event.payload.call;
        running.set(callId, { name, subject: toolSubject(given), since: Date.now() });
        hearing.begun(key);
        hearing.tool(key, [...running.values()].at(-1));
        return;
      }
      case "tool.finished":
        running.delete(event.payload.callId);
        hearing.tool(key, [...running.values()].at(-1));
        if (event.payload.isError) hearing.stumbled(key);
        return;
      case "turn.completed":
      case "turn.interrupted":
        steps.delete(event.sessionId);
        if (event.type === "turn.interrupted" || event.payload.message.role !== "assistant")
          return hearing.ended(key);
        if (hasReplyText(event.payload.message)) hearing.replied(key);
        else hearing.ended(key);
        if (plan && event.payload.usage?.billed === "plan") hearing.paid(key, plan);
    }
  };
}

const retryMs = 2_000;

/** One stream for each project with work, taken up again where it was left. */
export function follower(servers: ProjectServers, hear: (event: BusEnvelope) => void) {
  const streams = new Map<string, AbortController>();
  const cursors = new Map<string, { readonly server: string; readonly at: number }>();

  async function follow(root: string, signal: AbortSignal) {
    const { client } = await servers.reach(root);
    const last = cursors.get(root);
    const events = client.events({
      signal,
      // A server that started again counts its events from the beginning.
      since: last?.server === client.url ? last.at : undefined,
      pause: () => Promise.reject(new Error("The stream ended")),
    });
    for await (const event of events) {
      cursors.set(root, { server: client.url, at: event.id });
      if (!signal.aborted) hear(event);
    }
  }

  async function keepFollowing(root: string, signal: AbortSignal) {
    while (!signal.aborted) {
      await follow(root, signal).catch(() => {});
      if (!signal.aborted) await sleep(retryMs, signal);
    }
  }

  function update(roots: ReadonlySet<string>) {
    for (const [root, stream] of streams) {
      if (roots.has(root)) continue;
      stream.abort();
      streams.delete(root);
    }
    for (const root of roots) {
      if (streams.has(root)) continue;
      const stream = new AbortController();
      streams.set(root, stream);
      void keepFollowing(root, stream.signal);
    }
  }

  return { update, stop: () => update(new Set()) };
}
