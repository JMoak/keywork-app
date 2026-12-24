// What the reader knows of the open conversation between feed changes, for the town to play: the
// keeper writing, a send or an answer heard, the tool at hand, a stumble, a reply landing. Keyed by
// the contact's key; the town maps keys to its residents.

import type { Hatching } from "./gates.ts";
import { emptyMarket, type MarketMemory, marketAfterUse } from "./market.ts";

export interface Tool {
  readonly name: string;
  readonly subject: string;
  readonly since: number;
}

export interface Doings {
  /** The open conversation's creature while its draft is not empty; `until` once it empties. */
  draft: { key: string; since: number; until?: number } | undefined;
  heard: { key: string; at: number }[];
  tools: Map<string, Tool>;
  stumbles: Map<string, number>;
  replies: Map<string, number>;
  /** Since when each creature has had a turn running, from the send to its end. */
  turns: Map<string, number>;
  /** What the plans the keeper pays for last said, and the replies they paid for. */
  market?: MarketMemory | undefined;
  /** The creatures of the card that asks who should work with him. */
  hatching?: Hatching | undefined;
  /** Bumped when a tool or stumble changes what the creature is reading. */
  revision: number;
  /** Something changed between frames: the town should draw now. */
  wake: () => void;
}

/** A send keeps its creature listening a moment before it gets to work. */
export const sentHoldMs = 1_500;
/** The nod lands a moment after the message leaves the composer. */
export const nodAfterMs = 160;

export function createDoings(wake: () => void = () => {}): Doings & {
  write(key: string, on: boolean, now?: number): void;
  sent(key: string, now?: number): void;
  begun(key: string, now?: number): void;
  paid(key: string, plan: string, now?: number): void;
  answered(key: string, now?: number): void;
  tool(key: string, tool: Tool | undefined, now?: number): void;
  stumbled(key: string, now?: number): void;
  replied(key: string, now?: number): void;
  ended(key: string): void;
} {
  const doings = {
    draft: undefined as Doings["draft"],
    heard: [] as Doings["heard"],
    tools: new Map<string, Tool>(),
    stumbles: new Map<string, number>(),
    replies: new Map<string, number>(),
    turns: new Map<string, number>(),
    market: undefined as Doings["market"],
    hatching: undefined as Doings["hatching"],
    revision: 0,
    wake,
    write(key: string, on: boolean, now = Date.now()) {
      const draft = doings.draft;
      if (on) {
        if (draft?.key === key && draft.until === undefined) return;
        doings.draft = { key, since: draft?.key === key && draft.until ? draft.since : now };
      } else {
        if (draft?.key !== key || draft.until !== undefined) return;
        const sent = doings.heard.some((heard) => heard.key === key && heard.at >= now - 1_000);
        doings.draft = { ...draft, until: now + (sent ? sentHoldMs : 0) };
      }
      doings.wake();
    },
    sent(key: string, now = Date.now()) {
      hear(key, now + nodAfterMs);
      doings.turns.set(key, now);
      const draft = doings.draft;
      if (draft?.key === key && draft.until === undefined)
        doings.draft = { ...draft, until: now + sentHoldMs };
      doings.wake();
    },
    /** A turn nobody spoke for: the creature works without having listened. */
    begun(key: string, now = Date.now()) {
      if (doings.turns.has(key)) return;
      doings.turns.set(key, now);
      doings.wake();
    },
    /** A plan of the keeper's covered a reply to this creature. */
    paid(key: string, plan: string, now = Date.now()) {
      doings.market = marketAfterUse(doings.market ?? emptyMarket, {
        plan,
        creature: key,
        at: now,
      });
      doings.wake();
    },
    answered(key: string, now = Date.now()) {
      hear(key, now + 90);
      doings.wake();
    },
    tool(key: string, tool: Tool | undefined, now = Date.now()) {
      const held = doings.tools.get(key);
      if (held?.name === tool?.name && held?.subject === tool?.subject) return;
      if (tool) doings.tools.set(key, tool);
      else doings.tools.delete(key);
      // Work has started: the creature stops listening.
      if (tool && doings.draft?.key === key && (doings.draft.until ?? now) <= now + sentHoldMs)
        doings.draft = undefined;
      doings.revision++;
      doings.wake();
    },
    stumbled(key: string, now = Date.now()) {
      doings.stumbles.set(key, now);
      doings.revision++;
      doings.wake();
    },
    replied(key: string, now = Date.now()) {
      doings.replies.set(key, now);
      doings.tools.delete(key);
      doings.turns.delete(key);
      doings.revision++;
      doings.wake();
    },
    ended(key: string) {
      if (!doings.turns.delete(key)) return;
      doings.tools.delete(key);
      doings.wake();
    },
  };
  function hear(key: string, at: number) {
    doings.heard = [...doings.heard.filter((heard) => heard.at > at - 5_000), { key, at }];
  }
  return doings;
}
