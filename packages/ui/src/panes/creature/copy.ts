import { type Temperament, temperaments, temperamentWords } from "@keywork-app/client";
import type { LandmarkKind } from "@keywork-app/habitat";
import type { QuestionAnswer } from "@keywork-app/protocol";
import { formatCost } from "../../instruments/format.ts";
import type { ModelChoice, ModelClass, ThreadState, WorkshopHealthWord } from "./wire.ts";

export const creatureWord = "creature";

export const sectionWords = {
  temperament: "temperament",
  body: "body",
  workshop: "workshop",
  models: "models",
  threads: "threads",
  usage: "usage",
  chores: "chores",
  memory: "memory",
  remembered: "Remembered",
  calibration: "calibration",
  shadow: "your calls, shadowed",
} as const;

export const groupWords = {
  conversation: "conversation",
  threads: "threads",
  children: "children",
} as const;

export const threadStateWords: Readonly<Record<ThreadState, string>> = {
  working: "working",
  waiting: "waiting on you",
  back: "back",
  blocked: "blocked",
  paused: "paused",
};

export const workshopHealthWords: Readonly<Record<WorkshopHealthWord, string>> = {
  up: "up",
  resting: "resting",
  starting: "starting",
  unresponsive: "not responding",
  down: "down",
};

export const hostWorkshopLine = "runs directly on this computer";
export const workshopHealthUnknown = "health unknown";

export const inheritWord = "inherit";
export const inheritHint = "workspace, then user";
export const unpricedWord = "unpriced";
export const usageHeadings = ["", "sessions", "cost (USD)"] as const;
export const usagePeriods = { today: "today", week: "this week" } as const;

export const nothingEnforced =
  "Nothing is enforced: keeper.would-approve runs in shadow, every ask still waits for the " +
  "keeper, and no recommendation ever reaches a session.";
export const noAsksAnswered = "No answered asks yet · each ask you answer adds a row";
export const noReportRoute =
  "No report route on this node yet · `keywork creatures report` prints it in a shell";
export const oneWayDoorWord = "one-way door, stays ask-only";

export function decidedForYouLine(promotions: readonly { ruleClass: string }[]): string {
  const classes = [...new Set(promotions.map((promotion) => promotion.ruleClass))];
  return `${classes.join(", ")} ${classes.length === 1 ? "decides" : "decide"} for you: an ask in that class is logged as decided, and its notice carries the id to overturn it`;
}

export function calibrationLine(entry: {
  model: string;
  state: string;
  labelled: number;
  sampleSize: number;
  agreement?: number | undefined;
  lowerBound?: number | undefined;
}): string {
  const measured =
    entry.agreement === undefined || entry.lowerBound === undefined
      ? "agreement sealed until the sample completes"
      : `agreement ${(entry.agreement * 100).toFixed(1)}%, lower bound ${(entry.lowerBound * 100).toFixed(1)}%`;
  return `${entry.model} · ${entry.state} · ${entry.labelled} labelled of ${entry.sampleSize} planned · ${measured}`;
}

export const firstLines: Readonly<Record<LandmarkKind, string>> = {
  workshop: "the workshop was raised",
  tree: "the first crate delivered planted the tree",
  "lantern-post": "the first gate walked through lit the lantern post",
  weathervane: "the first chore that ran while you were away set the weathervane turning",
  chair: "the first time you took over its screen left the chair on the porch",
  well: "the first night it worked through dug the well",
};
export const nothingRemembered = "Nothing remembered yet · the first delivery plants the tree";

export const noCreatureHere = "no creature has that slug";
export const noSlugChosen = "no creature chosen";
export const noWorkshopToOpen = "it runs directly on this computer · it has no workshop to open";
export const noChoresToPause = "no chores to pause";
export const noNotesYet = "no notes yet";
export const skinRefusedWord = "skin refused";

export function emptyStateLine(makeChord: string): string {
  return `No creature yet · make one with ${makeChord}`;
}

export function handleLine(slug: string): string {
  return `@${slug}`;
}

export const headActWords = {
  face: "ledger",
  rename: "rename",
  skin: "body",
  policy: "models",
  conversation: "conversation",
  pause: "pause",
  file: "file",
  remove: "delete",
} as const;

export type HeadAct = keyof typeof headActWords;

export const headActs = Object.keys(headActWords) as HeadAct[];

export const changesItWord = "changes it";
export const opensItWord = "opens it";
export const opensChoresWord = "opens the chore board";
export const opensMemoryWord = "opens the memory pane";

export interface HeldTemperaments {
  temperament?: Temperament | undefined;
  range?: readonly Temperament[] | undefined;
  manner?: Temperament | undefined;
}

export function rangeOf(held: HeldTemperaments): readonly Temperament[] {
  return held.range ?? temperaments;
}

export function alsoWords(held: HeldTemperaments): string | undefined {
  const others = (held.range ?? []).filter((each) => each !== held.temperament);
  const words = others.map((each) => temperamentWords[each]);
  const last = words.pop();
  if (last === undefined) return undefined;
  return words.length === 0 ? `also ${last}` : `also ${words.join(", ")} or ${last}`;
}

export function forNowWords(held: HeldTemperaments): string | undefined {
  const { manner, temperament } = held;
  return manner === undefined || manner === temperament
    ? undefined
    : `${temperamentWords[manner]} for now`;
}

export function temperamentChoices(range: readonly Temperament[]): Record<string, string> {
  return Object.fromEntries(
    range.map((temperament, index) => [String(index + 1), temperamentWords[temperament]]),
  );
}

export function temperamentOfChoice(
  range: readonly Temperament[],
  key: string,
): Temperament | undefined {
  return range[Number(key) - 1];
}

export function choiceOfTemperament(
  range: readonly Temperament[],
  temperament: Temperament | undefined,
): string | undefined {
  const at = temperament === undefined ? -1 : range.indexOf(temperament);
  return at === -1 ? undefined : String(at + 1);
}

export function temperamentQuestion(name: string): string {
  return `favourite temperament for ${name}`;
}

export function temperamentChangedLine(temperament: Temperament): string {
  return `temperament: ${temperamentWords[temperament]}`;
}

export function bodyLine(skin: string, seed: number): string {
  return `${skin} · seed ${seed}`;
}

export const workshopKindWords: Readonly<Record<string, string>> = {
  sbx: "sealed",
  host: `bare: ${hostWorkshopLine}`,
};

export function workshopLine(
  substrate: string | undefined,
  health: WorkshopHealthWord | undefined,
): string {
  const kind = substrate === undefined ? undefined : (workshopKindWords[substrate] ?? substrate);
  const parts = [kind, health === undefined ? workshopHealthUnknown : workshopHealthWords[health]];
  return parts.filter((part): part is string => part !== undefined).join(" · ");
}

export function modelChoiceLine(choice: ModelChoice): string {
  return choice === "inherit"
    ? `${inheritWord} · ${inheritHint}`
    : `${choice.provider}/${choice.model}`;
}

export function classWord(modelClass: ModelClass): string {
  return modelClass;
}

export function costWord(costNanos: number | null | undefined): string {
  return costNanos === null || costNanos === undefined
    ? unpricedWord
    : formatCost(costNanos / 1e9).slice(1);
}

export function childrenWord(count: number): string {
  return count === 1 ? "1 child" : `${count} children`;
}

export function choresLine(facts: {
  total: number;
  off: number;
  next: { title: string; at: string } | undefined;
}): string {
  if (facts.total === 0) return "no chores";
  const parts = [
    facts.total === 1 ? "1 chore" : `${facts.total} chores`,
    facts.off > 0 ? `${facts.off} off` : undefined,
    facts.next === undefined ? undefined : `next: ${facts.next.title} at ${facts.next.at}`,
  ];
  return parts.filter((part): part is string => part !== undefined).join(" · ");
}

export function memoryLine(notes: number | undefined, inbox: number): string {
  const noteCount =
    notes === undefined
      ? noNotesYet
      : notes === 1
        ? "1 note in its layer"
        : `${notes} notes in its layer`;
  const waiting = inbox === 0 ? "inbox empty" : `${inbox} in the inbox`;
  return `${noteCount} · ${waiting}`;
}

export function shadowClassLine(facts: {
  ruleClass: string;
  rows: number;
  agreement: number | undefined;
  wouldAct: number;
  gradeWord: string;
  oneWayDoor: boolean;
}): string {
  const parts = [
    facts.rows === 1 ? "1 row" : `${facts.rows} rows`,
    facts.agreement === undefined ? undefined : `agreement ${percent(facts.agreement)}`,
    `would act ${facts.wouldAct}`,
    facts.oneWayDoor ? oneWayDoorWord : facts.gradeWord,
  ];
  return parts.filter((part): part is string => part !== undefined).join(" · ");
}

export function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

export function deleteTitle(name: string): string {
  return `Delete ${name}`;
}

export function goesLine(facts: {
  name: string;
  threads: number;
  notes: number;
  chores: number;
  workshop: string | undefined;
}): string {
  const items = [
    `${facts.name}'s threads (${facts.threads}, to trash)`,
    `its notes (${facts.notes})`,
    `its chores (${facts.chores})`,
  ];
  if (facts.workshop === undefined) return `Goes: ${joinWithAnd(items)}.`;
  return `Goes: ${items.join(", ")}, and its workshop ${facts.workshop} unless you keep it.`;
}

export const staysLine =
  "Stays: your own notes, the workspace, everything already in the storehouse, and the " +
  "plaque on the boarded workshop.";

export function doesNotUndoLine(name: string): string {
  return `Deleting does not undo anything ${name} already did. The audit log keeps every step.`;
}

export const keepWorkshopWord = "keep the workshop";
export const cancelWord = "Cancel";

export function deleteButtonWord(name: string): string {
  return `Delete ${name}`;
}

export function cardKeysLine(keys: { confirm: string; keep: string | undefined }): string {
  const parts = [
    `${keys.confirm} deletes`,
    keys.keep === undefined ? undefined : `${keys.keep} toggles keeping the workshop`,
    "any other key cancels",
  ];
  return parts.filter((part): part is string => part !== undefined).join(" · ");
}

export function goneLine(facts: {
  name: string;
  threads: number;
  notes: number;
  chores: number;
  workshopKept: string | undefined;
  workshopGone: string | undefined;
}): string {
  const parts = [
    `${facts.name} is gone: ${facts.threads} ${facts.threads === 1 ? "thread" : "threads"} to trash`,
    `${facts.notes} ${facts.notes === 1 ? "note" : "notes"} retired`,
    `${facts.chores} ${facts.chores === 1 ? "chore" : "chores"} removed`,
    facts.workshopKept === undefined ? undefined : `workshop ${facts.workshopKept} kept`,
    facts.workshopGone === undefined ? undefined : `workshop ${facts.workshopGone} removed`,
  ];
  const said = parts.filter((part): part is string => part !== undefined).join(", ");
  return `${said}.`;
}

export function noVerbYetLine(thing: string, path: string, editorChord: string): string {
  return `Blocked: the node has no route to change the ${thing} yet. Next step: edit ${path}; ${editorChord} opens it in your editor.`;
}

export function refusedLine(thing: string, detail: string): string {
  return `Blocked: ${thing} refused, ${detail}.`;
}

export function renamedLine(name: string): string {
  return `now named ${name}`;
}

export function skinChangedLine(skin: string): string {
  return `body: ${skin}`;
}

export function policyChangedLine(modelClass: ModelClass, choice: ModelChoice): string {
  return `${modelClass}: ${choice === "inherit" ? inheritWord : `${choice.provider}/${choice.model}`}`;
}

export function pausedLine(count: number, resumeChord: string): string {
  const chores = count === 1 ? "1 chore does" : `${count} chores do`;
  return `Paused: ${chores} not fire until you resume; ${resumeChord} resumes. Live threads finish.`;
}

export function resumedLine(count: number): string {
  return count === 1
    ? "Resumed: 1 chore fires on schedule again."
    : `Resumed: ${count} chores fire on schedule again.`;
}

export const renamePlaceholder = "a plain name · short, pronounceable, one or two syllables";
export const renameLabel = "name";

export function modelClassLine(modelClass: ModelClass, now: string): string {
  return `${modelClass} · now ${now}`;
}
export const badName = "a name is one to sixty-four characters";

export function skinQuestion(name: string): string {
  return `body for ${name}`;
}

export function classQuestion(name: string): string {
  return `which class of ${name}'s models`;
}

export const classChoices: Readonly<Record<string, string>> = {
  s: "strong",
  l: "loop",
  d: "decide",
  v: "vision",
};

export const classOfChoice: Readonly<Record<string, ModelClass>> = {
  s: "strong",
  l: "loop",
  d: "decide",
  v: "vision",
};

export const faceWords = { ledger: "ledger", profile: "profile" } as const;

export const faceSpoken = { ledger: "its ledger", profile: "its profile" } as const;

export type LedgerSign = "asks" | "asked" | "running" | "back" | "done" | "blocked";

export const signGlyphs: Readonly<Record<LedgerSign, string>> = {
  asks: "?",
  asked: "?",
  running: "▸",
  back: "●",
  done: "✓",
  blocked: "!",
};

export const signWords: Readonly<Record<LedgerSign, string>> = {
  asks: "Question waiting on you",
  asked: "Question, answered",
  running: "Task, running",
  back: "Task, finished, not yet seen",
  done: "Task, done",
  blocked: "Task, blocked",
};

export const answerWords: Readonly<Record<QuestionAnswer, string>> = {
  granted: "allowed",
  denied: "not allowed",
  lapsed: "lapsed",
};

export const conversationWords = {
  open: "talking",
  ended: "talk ended",
  closed: "talk closed",
} as const;

export const spokenConversationWords = {
  open: "a conversation about it is open",
  ended: "its conversation ended with the answer",
  closed: "you closed its conversation",
} as const;

export const nowWord = "now";

export function doingLine(projects: readonly string[], running: readonly string[]): string {
  const working = workingWords(running);
  if (projects.length === 0)
    return working === undefined ? "No project yet." : `${upFirst(working)}.`;
  const named =
    projects.length > 3 ? [...projects.slice(0, 2), `${projects.length - 2} more`] : projects;
  return `On ${joinWithAnd(named)}${working === undefined ? "" : `, ${working}`}.`;
}

export function waitingLine(waiting: number): string {
  if (waiting === 0) return "Nothing waits on you.";
  return waiting === 1 ? "One question waits on you." : `${waiting} questions wait on you.`;
}

function workingWords(running: readonly string[]): string | undefined {
  const [first] = running;
  if (first === undefined) return undefined;
  const more = running.length === 1 ? "" : ` and ${running.length - 1} more`;
  return `working on "${first}"${more}`;
}

function upFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function waitingCount(waiting: number): string {
  if (waiting === 0) return "nothing waiting";
  return waiting === 1 ? "1 question" : `${waiting} questions`;
}

export function formWord(displayName: string): string {
  return displayName.charAt(0).toLowerCase() + displayName.slice(1);
}

export function ledgerLabel(name: string): string {
  return `${name}'s ledger: questions for you first, then tasks`;
}

export function emptyLedgerLine(name: string): string {
  return `Nothing on ${name}'s ledger yet. Its questions and tasks gather here.`;
}

export const noLedgerLine =
  "This engine keeps no ledger yet · questions and tasks appear once it does";
export const readingLedgerLine = "reading the ledger";
export const answeredAlreadyLine =
  "That question is already answered · nothing is left to talk through";

export function conversationRefusedLine(detail: string): string {
  return `Blocked: the conversation did not open, ${detail}.`;
}

export function projectNotOpenLine(project: string): string {
  return `${project} is not open here`;
}

export function ledgerHint(
  keys: { open: string; down: string; up: string; face: string },
  rows: number,
  talks = true,
): string {
  const profile = `${keys.face} its profile`;
  const moving = `${keys.down} ${keys.up} move · ${profile}`;
  if (rows === 0) return profile;
  return talks ? `${keys.open} talk it over · ${moving}` : moving;
}

export function spokenRow(facts: {
  sign: LedgerSign;
  title: string;
  project: string | undefined;
  answer: QuestionAnswer | null;
  conversation: keyof typeof spokenConversationWords | undefined;
  age: string | undefined;
}): string {
  const parts = [
    `${signWords[facts.sign]}: ${facts.title}`,
    facts.project === undefined ? undefined : `in ${facts.project}`,
    facts.answer === null ? undefined : answerWords[facts.answer],
    facts.conversation === undefined ? undefined : spokenConversationWords[facts.conversation],
    facts.age,
  ];
  return parts.filter((part): part is string => part !== undefined).join(", ");
}

export function spokenAge(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function joinWithAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
