import { pathReading } from "@keywork-app/client";
import { restoreEntryTypes, type SessionEntries } from "@keywork-app/protocol";
import { createEffect, on, onCleanup } from "solid-js";
import { z } from "zod";
import type { ShellSeams } from "../registry.ts";
import type { ControlAsk } from "./control-row.tsx";
import { isSettled, leftUnchanged, redoneNotice, refusalNotice, undoneNotice } from "./controls.ts";
import { goingBackItem, type LedgerConfirm, promptExcerpt } from "./turn-ledger.ts";

type Direction = "undo" | "redo";

interface Review {
  readonly snapshot: string;
  readonly confirm?: ControlAsk;
}

export function conversationHistory(
  shell: ShellSeams,
  sessionId: () => string | undefined,
  say: (text: string) => void,
  ask: (pending: LedgerConfirm) => void,
  holdIfWriting?: (text: string) => boolean,
) {
  let active = true;
  let reading = false;
  let revision = 0;
  createEffect(
    on(
      sessionId,
      () => {
        revision++;
      },
      { defer: true },
    ),
  );
  onCleanup(() => {
    active = false;
  });

  const review = async (command: Direction, id: string, approved?: string): Promise<void> => {
    if (!active || reading || sessionId() !== id) return;
    const request = ++revision;
    reading = true;
    const here = () => active && sessionId() === id && revision === request;
    try {
      const plan = await planFor(shell, command, id).catch(() => undefined);
      if (!here()) return;
      if (!plan) return say(`couldn’t preview this ${command} · try again`);
      if (approved !== undefined && approved !== plan.snapshot)
        return say(`the turn or its files changed · run /${command} again to review`);
      if (approved === undefined && plan.confirm) {
        return ask({
          ask: plan.confirm,
          answer: async (reply) => {
            if (!here()) return;
            if (reply !== true) return say(leftUnchanged);
            await review(command, id, plan.snapshot);
          },
        });
      }
      let held = false;
      const hold = (text: string) => {
        held = active && sessionId() === id && holdIfWriting?.(text) === true;
        return held;
      };
      const answer =
        command === "undo"
          ? await shell.store.controls.undo(id, hold)
          : await shell.store.controls.redo(id);
      if (!here()) return;
      if (!isSettled(answer)) return say(refusalNotice(answer));
      say("prompt" in answer ? undoneNotice(answer, held) : redoneNotice);
    } catch {
      if (here()) say(`${command} could not be confirmed · check the conversation and files`);
    } finally {
      reading = false;
    }
  };
  return {
    undo: (id: string) => review("undo", id),
    redo: (id: string) => review("redo", id),
  };
}

async function planFor(
  shell: ShellSeams,
  command: Direction,
  id: string,
): Promise<Review | undefined> {
  const log = await shell.client.entries(id);
  if (!log || log.sessionId !== id) return undefined;
  if (command === "redo") return redoPlan(log);
  const last = pathReading(log).turns.at(-1);
  if (!last) return checkpointPlan(command, log.leafId);
  const preview = await shell.client.previewRestore(id, last.turn);
  if (
    typeof preview === "string" ||
    preview.scope !== "session" ||
    preview.turn !== last.turn ||
    preview.prompt.entryId !== last.promptId ||
    preview.undoneTurns !== 1
  )
    return undefined;
  const snapshot = JSON.stringify([log.leafId, preview]);
  const items = preview.files
    .filter((file) => file.goesBack)
    .map((file) => goingBackItem(file, preview.others));
  if (items.length === 0) return { snapshot };
  return {
    snapshot,
    confirm: {
      kind: "confirm",
      question: `undo turn ${preview.turn}, "${promptExcerpt(preview.prompt.text)}"? this also undoes later edits in these files · y/n`,
      items,
    },
  };
}

const restoreFacts = z.object({
  from: z.string().nullable(),
  files: z.string().nullable(),
  redo: z.string().nullable(),
  paths: z.array(z.string()).optional(),
});

// Redo uses the saved paths, even those that already matched when undo ran.
// A later message supersedes the restore. Ignore records on other branches.
function redoPlan(log: SessionEntries): Review | undefined {
  const byId = new Map(log.entries.map((entry) => [entry.id, entry]));
  for (const id of [...log.activePath].reverse()) {
    const entry = byId.get(id);
    if (!entry) return undefined;
    if (entry.type === "message") break;
    if (entry.type !== "custom" || entry.customType !== restoreEntryTypes.restore) continue;
    const facts = restoreFacts.safeParse(entry.data);
    if (!facts.success) return undefined;
    const { files, redo, paths } = facts.data;
    const snapshot = JSON.stringify([log.leafId, id, facts.data]);
    if (redo === null) return files === null ? { snapshot } : undefined;
    if (paths === undefined) return checkpointPlan("redo", snapshot);
    if (paths.length === 0) return { snapshot };
    return {
      snapshot,
      confirm: {
        kind: "confirm",
        question: "redo? this replaces any edits since the undo in these files · y/n",
        items: paths.map((text) => ({ text, note: "saved version" })),
      },
    };
  }
  return checkpointPlan("redo", log.leafId);
}

function checkpointPlan(command: Direction, leaf: string | null): Review {
  return {
    snapshot: JSON.stringify([command, leaf]),
    confirm: {
      kind: "confirm",
      question: `${command} the workspace checkpoint? files across the workspace may be replaced · y/n`,
    },
  };
}
