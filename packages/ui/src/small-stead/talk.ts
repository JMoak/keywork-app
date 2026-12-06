import type { FeedItem, PromptOutcome, SendBehavior } from "@keywork-app/protocol";
import { type Accessor, createSignal } from "solid-js";

export interface SayingSeams {
  conversationOf(creature: string): Promise<string | undefined> | string | undefined;
  prompt(session: string, text: string, behavior: SendBehavior): Promise<PromptOutcome>;
}

export type Said = { readonly ok: true } | { readonly ok: false; readonly said: string };

export const talkWords = {
  noConversation: "It has no conversation yet. Bring the stead forward to start one.",
  gone: "Not sent. Its conversation is gone.",
  notSent: (why: string): string => `Not sent. ${why}`,
  sayTo: (name: string): string => `say to ${name}`,
  working: "working",
} as const;

// What he types on the line goes to the creature's own conversation as a message from him, sent
// the way the console's own line sends it: taken now, into the turn that is running if one is.
export async function sayTo(seams: SayingSeams, creature: string, text: string): Promise<Said> {
  try {
    const session = await seams.conversationOf(creature);
    if (session === undefined || session === "") return notSaid(talkWords.noConversation);
    const outcome = await seams.prompt(session, text.trim(), "steer");
    return outcome === "missing" ? notSaid(talkWords.gone) : { ok: true };
  } catch (cause) {
    return notSaid(talkWords.notSent(cause instanceof Error ? cause.message : String(cause)));
  }
}

function notSaid(said: string): Said {
  return { ok: false, said };
}

export interface TalkLineSeams {
  // Whether the window the line stands in has the keyboard now, and the way to take it or let it go.
  holdsKeyboard(): boolean;
  keyboard(hold: boolean): void;
  send(creature: string, text: string): void;
}

export interface TalkLine {
  readonly at: Accessor<string | undefined>;
  draftFor(creature: string): string;
  keep(creature: string, draft: string): void;
  open(creature: string): void;
  typed(text: string): void;
  send(): void;
  close(): void;
  lostTheKeyboard(): void;
}

// The one line that opens at a creature. It opens only at his press or key. The window takes the
// keyboard for the length of the line and gives it back where it was: to the app he was in when
// the line took it from there, or to the window's own keys when the window already had it. What
// he had typed and did not send waits for the next time the line opens at that creature.
export function createTalkLine(seams: TalkLineSeams): TalkLine {
  const [at, setAt] = createSignal<string>();
  const drafts = new Map<string, string>();
  let tookTheKeyboard = false;

  const keep = (creature: string, draft: string): void => {
    if (draft.trim() === "") drafts.delete(creature);
    else drafts.set(creature, draft);
  };
  const shut = (giveBack: boolean): void => {
    if (at() === undefined) return;
    setAt(undefined);
    if (giveBack && tookTheKeyboard) seams.keyboard(false);
    tookTheKeyboard = false;
  };

  return {
    at,
    draftFor: (creature) => drafts.get(creature) ?? "",
    keep,
    open: (creature) => {
      const opens = at() === undefined;
      if (opens) tookTheKeyboard = !seams.holdsKeyboard();
      setAt(creature);
      if (opens && tookTheKeyboard) seams.keyboard(true);
    },
    typed: (text) => {
      const creature = at();
      if (creature !== undefined) keep(creature, text);
    },
    send: () => {
      const creature = at();
      if (creature === undefined) return;
      const text = drafts.get(creature);
      drafts.delete(creature);
      shut(true);
      if (text !== undefined) seams.send(creature, text.trim());
    },
    close: () => shut(true),
    lostTheKeyboard: () => shut(false),
  };
}

// A creature he spoke to: what stood as its latest work when he spoke, and when that was by this
// machine's clock. The engine's clock is never held against it.
export interface SpokenTo {
  readonly was: string;
  readonly at: number;
}

export function standingOf(item: FeedItem | undefined): string {
  return item === undefined ? "" : `${item.id} ${item.stateAt}`;
}

// Whether a creature he spoke to is still owed its answer: from his message, while the work that
// stood there still stands unchanged, until the work that answers it has settled.
export function stillAwaited(spoken: SpokenTo, latest: FeedItem | undefined): boolean {
  if (standingOf(latest) === spoken.was) return true;
  return latest?.state === "working" || latest?.state === "needs-you";
}

export const awaitedAtMostMs = 10 * 60_000;
