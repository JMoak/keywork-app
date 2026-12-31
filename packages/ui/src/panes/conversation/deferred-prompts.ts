import { ServerRefusal } from "@keywork-app/client";
import type { PromptBehavior, QueuedPrompt } from "@keywork-app/protocol";
import { createSignal, onCleanup } from "solid-js";
import { broughtBackNotice, type QueueDraft, setAsideNotice } from "../../composer/queue-editor.ts";
import type { SessionStore } from "../../shell/session-store.ts";

export function createSetAside(
  sessionId: string | undefined,
  store: Pick<SessionStore, "prompt" | "sendNow" | "gone">,
  paused: () => boolean,
  say: (...lines: string[]) => void,
  returnDraft: (text: string) => void,
) {
  const [waiting, setWaiting] = createSignal<readonly QueuedPrompt[]>([]);
  const [review, setReview] = createSignal<"uncertain" | "missing">();
  const status = () => (sessionId !== undefined && store.gone(sessionId) ? "missing" : review());
  const retire = () => setWaiting((items) => items.slice(1));
  const [receiving, setReceiving] = createSignal(0);
  let active = true;
  let restoring = false;
  onCleanup(() => {
    active = false;
    if (waiting().length > 0) say();
  });

  const report = (notice?: string): void => {
    if (!active) return;
    const lines: string[] = [];
    if (notice !== undefined) lines.push(notice);
    else if (status() === "missing") lines.push("this session is gone");
    else if (status() === "uncertain") lines.push(uncertainDelivery);
    if (waiting().length > 0) {
      lines.push(
        status() === undefined ? setAsideNotice(waiting().length) : reviewHint(waiting().length),
      );
    }
    say(...lines);
  };

  const keep = (prompts: readonly QueuedPrompt[]) => {
    if (!active || prompts.length === 0) return;
    if (waiting().length === 0) setReview(undefined);
    setWaiting((items) => [...items, ...prompts]);
    if (!restoring) report();
  };
  const missing = () => {
    setReview("missing");
    report();
  };
  const sendHere = async (id: string, text: string, behavior: PromptBehavior) => {
    const outcome =
      behavior === "now" ? await store.sendNow(id, text) : await store.prompt(id, text, behavior);
    if (!active) return;
    if (outcome === "missing") {
      returnDraft(text);
      return missing();
    }
    if (typeof outcome !== "string") keep(outcome);
  };

  const restore = async (id: string): Promise<void> => {
    const batch = waiting();
    restoring = true;
    say("bringing back set-aside prompts");
    try {
      for (const prompt of batch) {
        if (status() === "missing") return report();
        if (paused()) return say(pausedNotice);
        const outcome = await store.prompt(id, prompt.text, "queue");
        if (!active) return;
        if (outcome === "missing") return missing();
        retire();
      }
      report(broughtBackNotice(batch.length));
    } catch (cause) {
      if (!active) return;
      if (cause instanceof ServerRefusal && refusedBeforeAcceptance.has(cause.status)) {
        return report(cause.message);
      }
      setReview("uncertain");
      report();
    } finally {
      restoring = false;
    }
  };

  return {
    protects: (drafting: boolean) =>
      receiving() > 0 || waiting().length > 0 || (drafting && status() === "missing"),
    async receive(send: () => Promise<void>) {
      setReceiving((count) => count + 1);
      try {
        await send();
      } finally {
        setReceiving((count) => count - 1);
      }
    },
    hold: () => (waiting().length > 0 && status() === "missing" ? recoveryNotice : undefined),
    keep,
    sendIfWaiting(text: string, behavior: PromptBehavior) {
      if (!active || sessionId === undefined || waiting().length === 0) return;
      return sendHere(sessionId, text, behavior);
    },
    bringBack(draft: QueueDraft): boolean {
      const next = waiting()[0];
      if (!active || sessionId === undefined || next === undefined) return false;
      if (restoring) return true;
      if (status() === undefined) {
        void restore(sessionId);
        return true;
      }
      draft.edit(next.text);
      retire();
      if (status() === "missing") {
        report("this session is gone · copy the draft to keep it");
      } else {
        setReview(undefined);
        report(uncertainDelivery);
      }
      return true;
    },
  };
}

const refusedBeforeAcceptance: ReadonlySet<number> = new Set([400, 401, 409, 422]);
const recoveryNotice =
  "copy or clear your draft · alt+↑ reviews the remaining prompts in this pane";
const pausedNotice = "still set aside · alt+↑ once this session can take prompts again";
const uncertainDelivery =
  "that prompt may have arrived · check the conversation and queue before sending it again";

function reviewHint(count: number): string {
  const prompts = count === 1 ? "1 prompt" : `${count} prompts`;
  return `${prompts} held · alt+↑ on an empty prompt puts the next one in the draft for review`;
}
