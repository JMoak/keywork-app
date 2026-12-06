import { type PromisesClient, promisesChangeOf, type ServerFeed } from "@keywork-app/client";
import { project } from "@keywork-app/habitat";
import {
  type AnsweredQuestion,
  type CreaturePromises,
  isServedRefusal,
  type PromiseAnswer,
  type PromiseQuestion,
  type ServedRefusal,
} from "@keywork-app/protocol";
import { type Accessor, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { onReconnected } from "../../shell/surfaces-store.ts";
import type { ShellSeams } from "../registry.ts";
import type { HabitatWorld } from "./habitat.ts";

export interface UpkeepSeams {
  readonly client: PromisesClient;
  readonly feed: Pick<ServerFeed, "subscribe" | "onNotice">;
}

export interface UpkeepQuestions {
  asked: Accessor<readonly PromiseQuestion[]>;
  answer(question: PromiseQuestion, answer: PromiseAnswer): Promise<UpkeepAnswered>;
}

export type UpkeepAnswered =
  | { readonly ok: true; readonly done: string }
  | { readonly ok: false; readonly reason: string };

export function upkeepSeamsOf(shell: Pick<ShellSeams, "client" | "feed">): UpkeepSeams {
  return { client: shell.client, feed: shell.feed };
}

export function followUpkeepQuestions(habitat: HabitatWorld, upkeep: UpkeepQuestions): void {
  createEffect(
    on(upkeep.asked, (asked) => {
      const ts = new Date().toISOString();
      const questions = asked.map(({ id, creature, since }) => ({ id, creature, since }));
      habitat.update((world) => project(world, { type: "keeper.upkeep", ts, questions }));
    }),
  );
}

export function createUpkeepQuestions(
  seams: UpkeepSeams,
  creatures: () => readonly string[],
): UpkeepQuestions {
  const [byCreature, setByCreature] = createSignal<Readonly<Record<string, PromiseQuestion[]>>>({});
  const seated = createMemo(() => [...creatures()].sort(), [], { equals: sameSlugs });
  let disposed = false;

  const keep = (promises: CreaturePromises): void => {
    if (disposed) return;
    setByCreature((held) => ({ ...held, [promises.creature]: [...promises.questions] }));
  };
  const read = async (creature: string): Promise<void> => {
    const answer = await answered(() => seams.client.creaturePromises(creature));
    if (answer !== undefined && !isServedRefusal(answer)) keep(answer);
  };
  const readEvery = (slugs: readonly string[]): void => {
    for (const slug of slugs) void read(slug);
  };

  createEffect(
    on(seated, (slugs) => {
      setByCreature((held) => onlyOf(held, slugs));
      readEvery(slugs);
    }),
  );
  onCleanup(
    seams.feed.subscribe((batch) => {
      for (const envelope of batch) {
        const promises = promisesChangeOf(envelope);
        if (promises !== undefined) keep(promises);
        // A host asked about, answered or taken back: the creature's questions follow.
        const reach = reachChangeOf(envelope);
        if (reach !== undefined && seated().includes(reach)) void read(reach);
      }
    }),
  );
  onCleanup(onReconnected(seams.feed, () => readEvery(seated())));
  onCleanup(() => {
    disposed = true;
  });

  return {
    asked: createMemo(() =>
      seated()
        .flatMap((slug) => byCreature()[slug] ?? [])
        .sort((a, b) => a.since.localeCompare(b.since)),
    ),
    answer: (question, answer) =>
      answerUpkeepQuestion(seams.client, question.creature, question.id, answer, keep),
  };
}

export async function answerUpkeepQuestion(
  client: Pick<PromisesClient, "answerCreatureQuestion">,
  creature: string,
  questionId: string,
  answer: PromiseAnswer,
  keep?: (promises: CreaturePromises) => void,
): Promise<UpkeepAnswered> {
  const outcome = await answered(() => client.answerCreatureQuestion(creature, questionId, answer));
  if (outcome === undefined) return { ok: false, reason: unanswered };
  if (isServedRefusal(outcome)) return { ok: false, reason: outcome.detail };
  keep?.(outcome.promises);
  return { ok: true, done: outcome.done };
}

export function choreQuestion(
  asked: readonly PromiseQuestion[],
  creature: string,
  routineId: string,
): PromiseQuestion | undefined {
  return asked.find(
    (question) => question.creature === creature && question.about.chores.includes(routineId),
  );
}

export const unanswered = "The engine did not answer. Nothing changed.";

async function answered<Answer extends CreaturePromises | AnsweredQuestion>(
  ask: () => Promise<Answer | ServedRefusal>,
): Promise<Answer | ServedRefusal | undefined> {
  try {
    return await ask();
  } catch {
    return undefined;
  }
}

function onlyOf(
  held: Readonly<Record<string, PromiseQuestion[]>>,
  slugs: readonly string[],
): Record<string, PromiseQuestion[]> {
  return Object.fromEntries(Object.entries(held).filter(([slug]) => slugs.includes(slug)));
}

function sameSlugs(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((slug, at) => slug === other[at]);
}

function reachChangeOf(envelope: {
  readonly type: string;
  readonly payload: unknown;
}): string | undefined {
  if (envelope.type !== "workshop.changed") return undefined;
  const payload = envelope.payload as { change?: unknown; workshop?: { creature?: unknown } };
  return payload.change === "reach" && typeof payload.workshop?.creature === "string"
    ? payload.workshop.creature
    : undefined;
}
