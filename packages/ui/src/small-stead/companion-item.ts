import type { FeedItem, FeedState } from "@keywork-app/protocol";
import { type Accessor, createEffect, createSignal, on, onCleanup } from "solid-js";
import type { AnswerPick, CompanionItem } from "../companion/port.ts";
import { asksToRun } from "../feed/commands.ts";
import { feedCopy, saidOnce } from "../feed/look.ts";
import { needsHim } from "../feed/order.ts";

export interface ItemFacts {
  command?: string | null | undefined;
  nameOf(creature: string): string;
  answersFor(session: string, callId: string): readonly AnswerPick[];
}

// The item his bubble shows while he is with the companion, and whether it needed him then.
export interface HeldItem {
  readonly id: string;
  readonly needsYou: boolean;
}

// The item the companion's bubble shows: the newest that needs him, else the one that arrived
// last on the feed. Only items about a creature. While he is with the companion it keeps the
// item it shows him, until that one is answered or leaves the feed.
export function companionItemAmong(
  items: readonly FeedItem[],
  arrived: FeedItem | undefined,
  held?: HeldItem,
): FeedItem | undefined {
  const kept = stillShown(items, held);
  if (kept !== undefined) return kept;
  const needing = needingHim(items)[0];
  if (needing !== undefined) return needing;
  if (arrived === undefined) return undefined;
  return items.find((item) => item.id === arrived.id);
}

function stillShown(items: readonly FeedItem[], held: HeldItem | undefined): FeedItem | undefined {
  const item = held === undefined ? undefined : items.find((each) => each.id === held.id);
  if (item === undefined || item.creature === null) return undefined;
  return held?.needsYou === true && !needsHim(item) ? undefined : item;
}

export function needingHim(items: readonly FeedItem[]): FeedItem[] {
  return items
    .filter((item) => item.creature !== null && needsHim(item))
    .sort((a, b) => (a.stateAt < b.stateAt ? 1 : a.stateAt > b.stateAt ? -1 : 0));
}

// How many more need him than the one the bubble shows; nothing to count while it shows a
// passing line.
export function moreNeedingHim(items: readonly FeedItem[], shown: FeedItem | undefined): number {
  if (shown === undefined || !needsHim(shown)) return 0;
  return needingHim(items).filter((item) => item.id !== shown.id).length;
}

export function companionItemOf(item: FeedItem, facts: ItemFacts): CompanionItem {
  const creature = item.creature ?? "";
  const needs = item.state === "needs-you" ? item.needs : null;
  const once = saidOnce(item.title, item.line?.text);
  const name = facts.nameOf(creature);
  const said = once.line ? item.line?.text : undefined;
  const command = facts.command === null ? feedCopy.commandMissing : facts.command;
  const state = stateWords[item.state];
  const canAnswer = needs?.kind === "ask" && (!asksToRun(item) || !!facts.command);
  return {
    id: item.id,
    creature,
    arrival: `${item.id} ${item.stateAt} ${item.line?.since ?? ""}`,
    title: once.title ? `${name} · ${item.title}` : name,
    line: command ?? (said === undefined ? state : needs === null ? `${state} · ${said}` : said),
    needsYou: needsHim(item),
    callId: canAnswer ? needs.callId : undefined,
    answers: canAnswer ? facts.answersFor(item.session ?? "", needs.callId) : ([] as const),
    ...(needs?.kind === "grants" && {
      accept: { creature, routineId: needs.routineId, digest: "" },
    }),
  };
}

export const passingLineMs = 4_500;

export interface PassingSeams {
  readonly item: Accessor<CompanionItem | undefined>;
  readonly pointerOver: Accessor<boolean>;
  readonly clock?: {
    now(): number;
    setTimeout(run: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

// The item the companion shows in its bubble now. What needs him stays until it is answered; a
// passing line stays four to five seconds after it arrives, its time standing still while his
// pointer is over the companion, and then the bubble is put away until the next arrival. A
// companion that comes on after a line arrived shows it only for what is left of that time.
export function companionBubbleItem(seams: PassingSeams): Accessor<CompanionItem | undefined> {
  const clock = seams.clock ?? {
    now: () => Date.now(),
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  const [passing, setPassing] = createSignal<CompanionItem>();
  let left = 0;
  let since = 0;
  let timer: unknown;
  const stop = (): void => {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
  };
  const run = (): void => {
    stop();
    since = clock.now();
    timer = clock.setTimeout(() => {
      timer = undefined;
      setPassing(undefined);
    }, left);
  };
  onCleanup(stop);
  createEffect(
    on(
      () => seams.item()?.arrival,
      () => {
        const item = seams.item();
        stop();
        if (item === undefined || item.needsYou) return setPassing(undefined);
        const since = item.arrivedAt === undefined ? 0 : Math.max(0, clock.now() - item.arrivedAt);
        if (since >= passingLineMs) return setPassing(undefined);
        setPassing(item);
        left = passingLineMs - since;
        if (!seams.pointerOver()) run();
      },
    ),
  );
  createEffect(
    on(
      seams.pointerOver,
      (over) => {
        if (passing() === undefined) return;
        if (over && timer !== undefined) {
          stop();
          left = Math.max(0, left - (clock.now() - since));
        } else if (!over && timer === undefined) run();
      },
      { defer: true },
    ),
  );
  return () => {
    const item = seams.item();
    if (item?.needsYou === true) return item;
    const shown = passing();
    return shown !== undefined && item?.id === shown.id ? item : shown;
  };
}

export const stateWords: Readonly<Record<FeedState, string>> = {
  working: "working",
  "needs-you": "needs you",
  delivered: "delivered",
  replied: "replied",
  stopped: "stopped",
  earned: "earned",
};
