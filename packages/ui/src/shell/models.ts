import type { RanchClient, ServerFeed } from "@keywork-app/client";
import {
  type BusEnvelope,
  type ConversationModel,
  isServedRefusal,
  type ModelCandidate,
  type ModelsReport,
} from "@keywork-app/protocol";
import { createSignal } from "solid-js";
import { connectedModels } from "../model-setup/inventory.ts";

export interface ModelsReading {
  report(): ModelsReport | undefined;
  read(): Promise<ModelsReport | undefined>;
}

export interface ModelsSeams {
  readonly client: Pick<RanchClient, "models">;
  readonly feed: Pick<ServerFeed, "subscribe" | "onNotice">;
}

export interface TalkingReading {
  of(creature: string): TalkingProfile | undefined;
}

interface TalkingProfile {
  readonly conversation: string;
  readonly talking: ConversationModel | undefined;
}

export interface TalkingSeams {
  readonly client: Pick<RanchClient, "creature">;
  readonly feed: Pick<ServerFeed, "subscribe" | "onNotice">;
}

const readings = new WeakMap<object, ModelsReading>();
const talkings = new WeakMap<object, TalkingReading>();

export function modelsReadingOf(seams: ModelsSeams): ModelsReading {
  const known = readings.get(seams.client);
  if (known !== undefined) return known;
  const reading = followModels(seams);
  readings.set(seams.client, reading);
  return reading;
}

export function followModels(seams: ModelsSeams): ModelsReading {
  const [report, setReport] = createSignal<ModelsReport>();
  let reading: Promise<ModelsReport | undefined> | undefined;
  let readingAgain: Promise<ModelsReport | undefined> | undefined;
  const ask = async (): Promise<ModelsReport | undefined> => {
    const answer = await Promise.resolve()
      .then(() => seams.client.models())
      .catch(() => undefined);
    if (answer === undefined || isServedRefusal(answer)) return undefined;
    setReport(answer);
    return answer;
  };
  const read = (): Promise<ModelsReport | undefined> => {
    if (reading === undefined) {
      reading = ask().finally(() => {
        reading = undefined;
      });
      return reading;
    }
    readingAgain ??= reading.then(() => {
      readingAgain = undefined;
      return read();
    });
    return readingAgain;
  };
  seams.feed.subscribe((batch) => {
    if (modelsChangedIn(batch)) void read();
  });
  seams.feed.onNotice((notice) => {
    if (notice.kind === "connected") void read();
  });
  void read();
  return { report, read };
}

export function talkingReadingOf(seams: TalkingSeams): TalkingReading {
  const known = talkings.get(seams.client);
  if (known !== undefined) return known;
  const reading = followTalking(seams);
  talkings.set(seams.client, reading);
  return reading;
}

// The engine announces `creature.talking` only for a creature whose profile was read since it
// started (contract 1.41), so each creature's profile is read once, and again after a reconnect.
export function followTalking(seams: TalkingSeams): TalkingReading {
  const followed = new Map<string, ReturnType<typeof followProfile>>();
  seams.feed.subscribe((batch) => {
    for (const envelope of batch) {
      if (envelope.type === "creature.talking")
        followed.get(envelope.payload.slug)?.receive(envelope.payload.talking);
    }
  });
  seams.feed.onNotice((notice) => {
    if (notice.kind !== "connected") return;
    for (const reading of followed.values()) void reading.read();
  });
  return {
    of: (creature) => {
      let reading = followed.get(creature);
      if (reading === undefined) {
        reading = followProfile(seams.client, creature);
        followed.set(creature, reading);
        void reading.read();
      }
      return reading.profile();
    },
  };
}

function followProfile(client: TalkingSeams["client"], creature: string) {
  const [profile, setProfile] = createSignal<TalkingProfile>();
  let request = 0;
  let sinceRequest: ConversationModel | undefined;
  const read = async (): Promise<void> => {
    const ticket = ++request;
    sinceRequest = undefined;
    const answer = await Promise.resolve()
      .then(() => client.creature(creature))
      .catch(() => undefined);
    if (ticket !== request || answer === undefined || isServedRefusal(answer)) return;
    setProfile({ conversation: answer.conversation, talking: sinceRequest ?? answer.talking });
  };
  const receive = (talking: ConversationModel): void => {
    sinceRequest = talking;
    setProfile((previous) => previous && { ...previous, talking });
  };
  return { profile, read, receive };
}

// The engine announces `probe` only when asking a server taught it something new (contract
// 1.41), so reading again on it ends: what a model can do is shown as soon as it is known.
export function modelsChangedIn(batch: readonly BusEnvelope[]): boolean {
  return batch.some((envelope) => envelope.type === "models.changed");
}

export function referenceOf(model: ModelCandidate): string {
  return `${model.provider}/${model.model}`;
}

export function candidateOf(reference: string): ModelCandidate | undefined {
  const slash = reference.indexOf("/");
  if (slash <= 0 || slash === reference.length - 1) return undefined;
  return { provider: reference.slice(0, slash), model: reference.slice(slash + 1) };
}

export function modelsOffered(report: ModelsReport | undefined): string[] {
  return report === undefined ? [] : connectedModels(report, () => true);
}

export function whyNoModelAnswers(report: ModelsReport | undefined): string | undefined {
  const talking = report?.conversation ?? report?.inherits?.strong;
  return talking !== undefined && "refused" in talking ? talking.refused : undefined;
}

export function onlyTalksNote(talking: ConversationModel | undefined): string | undefined {
  if (talking === undefined || "refused" in talking) return undefined;
  return talking.mode === "chat" ? talking.detail : undefined;
}

export function startingModelOnlyTalksNote(
  conversation: ConversationModel | undefined,
  talksOn: ModelCandidate | undefined,
): string | undefined {
  if (conversation === undefined || "refused" in conversation) return undefined;
  const same =
    talksOn === undefined ||
    (talksOn.provider === conversation.provider && talksOn.model === conversation.model);
  return same ? onlyTalksNote(conversation) : undefined;
}

export const narrowHint = "type to narrow";

export function matchesTyped(text: string, typed: string): boolean {
  return text.toLowerCase().includes(typed.toLowerCase());
}

export function modelsMatching(models: readonly string[], typed: string): string[] {
  return models.filter((model) => matchesTyped(model, typed));
}

export interface RowsShown<Row> {
  readonly rows: readonly Row[];
  readonly first: number;
  readonly more: number;
}

export function rowsAround<Row>(
  all: readonly Row[],
  picked: number,
  limit: number,
): RowsShown<Row> {
  const first = Math.max(0, Math.min(picked - Math.floor(limit / 2), all.length - limit));
  const rows = all.slice(first, first + limit);
  return { rows, first, more: all.length - rows.length };
}

export function typedAfter(typed: string, key: string): string | undefined {
  if (key === "Backspace") return typed.slice(0, -1);
  return key.length === 1 && key !== " " ? typed + key : undefined;
}

const choiceKeys = "123456789abcdefghijklmnopqrstuvwxyz";

export function modelChoiceKeys(models: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    models.slice(0, choiceKeys.length).map((model, at) => [choiceKeys[at] ?? "", model]),
  );
}
