import { ServerRefusal } from "@keywork-app/client";
import type { QueuedPrompt } from "@keywork-app/protocol";
import { onCleanup } from "solid-js";
import { broughtBackNotice, type QueueDraft, setAsideNotice } from "../../composer/queue-editor.ts";
import type { SessionStore } from "../../shell/session-store.ts";

export function createSetAside(
  sessionId: string | undefined,
  store: Pick<SessionStore, "prompt">,
  paused: () => boolean,
  say: (...lines: string[]) => void,
) {
  const waiting: QueuedPrompt[] = [];
  let active = true;
  let restoring = false;
  let review: "uncertain" | "missing" | undefined;
  onCleanup(() => {
    active = false;
    if (waiting.length > 0) say();
  });

  const report = (notice?: string): void => {
    const lines: string[] = [];
    if (notice !== undefined) lines.push(notice);
    else if (review === "missing") lines.push("this session is gone");
    else if (review === "uncertain") lines.push(uncertainDelivery);
    if (waiting.length > 0) {
      lines.push(
        review === undefined ? setAsideNotice(waiting.length) : reviewHint(waiting.length),
      );
    }
    say(...lines);
  };

  const restore = async (id: string): Promise<void> => {
    const batch = waiting.slice();
    restoring = true;
    say("bringing back set-aside prompts");
    try {
      for (const prompt of batch) {
        if (paused()) return say(pausedNotice);
        const outcome = await store.prompt(id, prompt.text, "queue");
        if (!active) return;
        if (outcome === "missing") {
          review = "missing";
          return report();
        }
        waiting.shift();
      }
      report(broughtBackNotice(batch.length));
    } catch (cause) {
      if (!active) return;
      if (cause instanceof ServerRefusal && refusedBeforeAcceptance.has(cause.status)) {
        return report(cause.message);
      }
      review = "uncertain";
      report();
    } finally {
      restoring = false;
    }
  };

  return {
    keep(prompts: readonly QueuedPrompt[]) {
      if (!active || prompts.length === 0) return;
      waiting.push(...prompts);
      if (!restoring) report();
    },
    bringBack(draft: QueueDraft): boolean {
      const next = waiting[0];
      if (!active || sessionId === undefined || next === undefined) return false;
      if (restoring) return true;
      if (review === undefined) {
        void restore(sessionId);
        return true;
      }
      draft.edit(next.text);
      waiting.shift();
      if (review === "missing") {
        report("this session is gone · copy the draft to keep it");
      } else {
        review = undefined;
        report(uncertainDelivery);
      }
      return true;
    },
  };
}

const refusedBeforeAcceptance: ReadonlySet<number> = new Set([400, 401, 409, 422]);
const pausedNotice = "still set aside · alt+↑ once this session can take prompts again";
const uncertainDelivery =
  "that prompt may have arrived · check the conversation and queue before sending it again";

function reviewHint(count: number): string {
  const prompts = count === 1 ? "1 prompt" : `${count} prompts`;
  return `${prompts} held · alt+↑ on an empty prompt puts the next one in the draft for review`;
}
