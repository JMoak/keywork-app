import {
  type FeedItem,
  type FeedState,
  type FeedThing,
  onceOnlyTools,
  type PromiseChoiceId,
} from "@keywork-app/protocol";
import { reasonOffers, takeBackOffer } from "../page/ask-card-why.ts";
import type { FeedAnswer } from "./acts.ts";
import { needsHim } from "./order.ts";

// An item is drawn in two forms: a two-line card where the feed has a column of its own, and a
// one-line row where it shares a small panel with the town.
export type FeedForm = "card" | "row";

// Where a card's chips stand: beside its line, as the study draws it, or beside its title, which
// leaves the line the card's whole width.
export type ChipsStand = "by-the-line" | "by-the-title";

// Sizes and waits of the drawn study that are settings, not rules: a ruling changes one line.
// (How many lines a card's line runs to before it is cut is `-webkit-line-clamp` in feed.css; a
// row's line is always one.)
// Whether the column's line of keys always stands at its foot, or only while the keys are asked
// for: while he walks the feed by key, or holds the leader.
export type KeysFoot = "always" | "when-asked";

// Whether a card spells its state beside the mark, or lets the mark and its colour say it and
// keeps the word for a pointer resting on the mark and for a screen reader.
export type StateWord = "always" | "in-the-mark";

// Whether a card always says how long ago it changed, or only while it is pointed at, walked
// onto, or older than `whenOldAfterMs`.
export type WhenShown = "always" | "pointed-or-old";

// Whether a card's title keeps full ink, or steps back where a line already says what the work is.
export type TitleInk = "full" | "quiet-beside-a-line";

// Whether every item stands on a plate, or only the one that needs him, with a plate coming
// under the pointer or the key cursor for the rest. A host that sets the feed on a ground of its
// own gives a plate's ink and its edge's with `--kw-feed-host-plate` and `--kw-feed-host-line` on
// anything around the list (feed.css); the theme's inks stand where it does not.
export type Plates = "always" | "when-pointed";

// In the one-line row: whether what waits ready is said in plain dim words, or in a box outlined
// in the creature's colour as a card says it.
export type RowReady = "dim-words" | "outlined";

// Whether the answer keys inside the ringed row that needs him stand bare, the ring saying
// enough, or each in an outline of its own.
export type RowKeys = "bare" | "outlined";

// Whether the line of the row that needs him is in full ink whoever wrote it, or dim where the
// engine wrote it, as in every other row.
export type RowNeedsLine = "full" | "by-who-wrote-it";

export const feedLook = {
  chipsStand: "by-the-title" as ChipsStand,
  keysFoot: "when-asked" as KeysFoot,
  stateWord: "in-the-mark" as StateWord,
  when: "pointed-or-old" as WhenShown,
  whenOldAfterMs: 3_600_000,
  titleInk: "quiet-beside-a-line" as TitleInk,
  plates: "when-pointed" as Plates,
  rowReady: "dim-words" as RowReady,
  rowKeys: "bare" as RowKeys,
  rowNeedsLine: "full" as RowNeedsLine,
  // How far apart rows stand: 4 while they stand bare; 2 suited rows that each stood on a plate.
  // The small stead sizes its rows by it.
  rowGapPx: 4,
  columnWidthPx: 312,
  shortChipBelowPx: 380,
  seenAfterMs: 1_000,
  seenWhenShown: 0.6,
  clockEveryMs: 20_000,
  historyShownAtMost: 60,
} as const;

export const stateWords: Readonly<Record<FeedState, string>> = {
  working: "working",
  "needs-you": "needs you",
  delivered: "delivered",
  replied: "replied",
  stopped: "stopped",
  earned: "earned",
};

export const feedCopy = {
  feed: "Feed",
  empty: "Nothing here yet. What your creatures do shows here.",
  stale: "stale",
  staleMeans: "no sign of life for ten minutes",
  quieted: "quieted until it needs you",
  undo: "undo",
  quiet: "quiet",
  unquiet: "unquiet",
  putAway: "put away",
  history: "History",
  walkHint: "j k walk · enter opens · q quiets · x puts away · u undoes a take-in · esc returns",
  whyPrompt: "why?",
} as const;

export function needingLine(count: number): string {
  return `${count} ${count === 1 ? "needs" : "need"} you`;
}

export function moreLine(count: number): string {
  return `+${count} more`;
}

export function foldedLine(count: number): string {
  return `and ${count} older, kept as a count`;
}

export function historyLine(count: number): string {
  return `${feedCopy.history} · ${count}`;
}

export function foldLabel(count: number, open: boolean): string {
  return `${feedCopy.history}, ${count} put away, ${open ? "shown" : "hidden"}`;
}

// How long ago it last changed, as short as a glance needs.
export function whenWord(at: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (!(minutes >= 1)) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

export function whenStands(at: string, now: number): "always" | "when-pointed" {
  const old = now - Date.parse(at) >= feedLook.whenOldAfterMs;
  return feedLook.when === "always" || old ? "always" : "when-pointed";
}

export interface SetChip {
  readonly words: string;
  readonly out: boolean;
}

// What an item says of its windows: how many stand out, else how many wait ready. The engine
// counts a thing as out once it is set out; a surface that knows which of those stand as windows
// says so. With some out, it also says how many of the set it out wait for room and how many are
// ready and not set out. Ready is only what he would want to open: what a creature showed and
// left ready, and a delivery's changes. A conversation the engine plans for the work is not, so
// an item whose set is only that says nothing; pressing it still opens the conversation.
export function setChipOf(
  item: FeedItem,
  short: boolean,
  standsOut: (settingId: string) => boolean = () => true,
): SetChip | undefined {
  const things = item.set?.things ?? [];
  const setOut = things.filter((thing) => thing.standing === "out");
  const out = setOut.filter((thing) => thing.setting !== null && standsOut(thing.setting)).length;
  const ready = things.filter(waitsReady).length;
  if (out > 0) {
    const waiting = setOut.length - out;
    const words = [
      `${out} out`,
      ...(waiting > 0 ? [`${waiting} waiting`] : []),
      ...(ready > 0 ? [`${ready} ready`] : []),
    ];
    return { words: words.join(" · "), out: true };
  }
  if (ready === 0) return undefined;
  const readyWord = short ? "ready" : `${ready === 1 ? "thing" : "things"} ready`;
  return { words: `${ready} ${readyWord}`, out: false };
}

export function waitsReady(thing: FeedThing): boolean {
  if (thing.standing === "ready") return true;
  return thing.standing === "planned" && thing.kind === "diff";
}

export interface SaidOnce {
  readonly title: boolean;
  readonly line: boolean;
}

// Which of an item's title and line to show, so nothing is said twice. A line that only repeats
// the title, or is the title cut short, leaves the title alone; a line that says the whole title
// and more, as an honour's does under a title cut from it, stands alone.
export function saidOnce(title: string, line: string | null | undefined): SaidOnce {
  const heading = wordsOf(title);
  const said = wordsOf(line ?? "");
  if (said === "" || said === heading || startsWith(heading, said, cut(line ?? ""))) {
    return { title: true, line: false };
  }
  if (heading === "" || startsWith(said, heading, cut(title))) return { title: false, line: true };
  return { title: true, line: true };
}

function wordsOf(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(…|\.\.\.)$/u, "")
    .replace(/[\s.,:;!?—-]+$/u, "")
    .toLowerCase();
}

function cut(text: string): boolean {
  return /(…|\.\.\.)$/u.test(text.trim());
}

function startsWith(whole: string, start: string, startWasCut: boolean): boolean {
  if (start === "" || !whole.startsWith(start)) return false;
  return startWasCut || !/[\p{L}\p{N}]/u.test(whole.charAt(start.length));
}

// A key that answers an item where it stands. `gives` is what the feed's `answer` act takes;
// "back" leaves the question of why a denial was given.
export interface AnswerKey {
  readonly key: string;
  readonly label: string;
  readonly gives: FeedAnswer | "back";
}

export function answerKeysOf(item: FeedItem, askingWhy: boolean): readonly AnswerKey[] {
  const needs = needsHim(item) ? item.needs : null;
  if (needs === null) return [];
  switch (needs.kind) {
    case "ask":
      return askingWhy ? whyKeys : askKeysFor(needs.tool);
    case "question":
      return needs.choices.map((choice, at) => ({
        key: String(at + 1),
        label: choice.label,
        gives: { kind: "choice", choice: choice.id as PromiseChoiceId },
      }));
    case "grants":
      return [{ key: "a", label: "accept", gives: { kind: "accept" } }];
    default:
      return [];
  }
}

export function answeredByKey(keys: readonly AnswerKey[], typed: string): AnswerKey | undefined {
  const key = typed === "Escape" ? takeBackOffer.key : typed.toLowerCase();
  return keys.find((answer) => answer.key === key);
}

// What a screen reader is told when an item arrives or changes state.
export function spokenOf(item: FeedItem, who: string | undefined): string {
  const once = saidOnce(item.title, item.line?.text);
  const title = once.title ? item.title : undefined;
  const subject = [who, title].filter((part) => part !== undefined && part !== "").join(", ");
  const line = item.line === null || !once.line ? "" : ` ${item.line.text}`;
  return `${subject}: ${stateWords[item.state]}.${line}`;
}

export function placeOf(item: FeedItem): string | undefined {
  if (item.project === null || item.directory === null) return undefined;
  return item.directory.replaceAll("\\", "/").replace(/\/+$/, "").split("/").at(-1) || undefined;
}

const askOnce: AnswerKey = { key: "y", label: "once", gives: { kind: "ask", pick: "approve" } };
const askSession: AnswerKey = {
  key: "s",
  label: "session",
  gives: { kind: "ask", pick: "session" },
};
const askDeny: AnswerKey = { key: "n", label: "deny", gives: { kind: "ask", pick: "deny" } };

function askKeysFor(tool: string): readonly AnswerKey[] {
  return onceOnlyTools.has(tool) ? [askOnce, askDeny] : [askOnce, askSession, askDeny];
}

const whyKeys: readonly AnswerKey[] = [
  ...reasonOffers.map(
    (offer): AnswerKey => ({
      key: offer.key,
      label: offer.label,
      gives: { kind: "ask", pick: "deny", reason: offer.reason },
    }),
  ),
  { key: takeBackOffer.key, label: takeBackOffer.label, gives: "back" },
];
