import type { FeedItem, PendingAsk } from "@keywork-app/protocol";
import { type Accessor, createMemo, createSignal } from "solid-js";
import { needsHim } from "./order.ts";

export type ReadAsks = (project: string | null) => Promise<readonly PendingAsk[]>;

export function asksToRun(item: FeedItem): boolean {
  return needsHim(item) && item.needs?.kind === "ask" && item.needs.tool === "bash";
}

export function commandsFor(items: Accessor<readonly FeedItem[]>, read: ReadAsks) {
  const commands = createMemo<Map<string, Accessor<string | null | undefined>>>((previous) => {
    const next = new Map<string, Accessor<string | null | undefined>>();
    const reads = new Map<string | null, Promise<readonly PendingAsk[]>>();
    for (const item of items()) {
      if (!asksToRun(item) || item.needs?.kind !== "ask") continue;
      const key = requestKey(item, item.needs.callId);
      const known = previous?.get(key);
      if (known) {
        next.set(key, known);
        continue;
      }
      const [command, setCommand] = createSignal<string | null>();
      next.set(key, command);
      const pending = reads.get(item.project) ?? read(item.project).catch(() => []);
      reads.set(item.project, pending);
      const callId = item.needs.callId;
      void pending.then((asks) => {
        const same = asks.filter((ask) => ask.callId === callId);
        const ask = same[0];
        if (same.length !== 1 || ask?.sessionId !== item.session || ask.tool !== "bash")
          return setCommand(null);
        const args = ask.arguments;
        const text = args && typeof args === "object" && "command" in args ? args.command : null;
        setCommand(typeof text === "string" && text.trim() ? text : null);
      });
    }
    return next;
  });
  return (item: FeedItem): string | null | undefined =>
    item.needs?.kind === "ask"
      ? commands().get(requestKey(item, item.needs.callId))?.()
      : undefined;
}

function requestKey(item: FeedItem, callId: string): string {
  return JSON.stringify([item.id, item.project, item.session, callId]);
}
