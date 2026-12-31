// What a creature did, in words: the plain lines in a conversation and the rows of the log. The
// window draws these words as they come; it knows no tool.
import type { ToolRun } from "@keywork-app/client";
import { stepOf, stepWords, toolName } from "../../habitat/src/creature/steps.ts";
import { clean } from "./source.ts";

export interface Deed {
  readonly tool: string;
  readonly subject: string;
  readonly state: "doing" | "did" | "slip";
  readonly since?: number | undefined;
  readonly ms?: number | undefined;
  readonly added?: number | undefined;
  readonly deleted?: number | undefined;
  /** How it came out, in a few words: "12 passed". */
  readonly note?: string | undefined;
  readonly output?: readonly string[] | undefined;
  /** What the log knows it by, so its line in the conversation can open it there. */
  readonly id?: string | undefined;
}

/** A tail of a line after its main words, in one tone: quiet, added or removed. */
export type Span = readonly [tone: "q" | "a" | "c", text: string];

export interface DeedLine {
  readonly role: Deed["state"];
  readonly text: string;
  readonly tail: readonly Span[];
  /** The step it stands for in the log; of a folded line, its first. */
  readonly step?: string | undefined;
}

export const notAllowed = "not allowed";
const stopped = "stopped";
const skipped = "skipped";
/** What stands after a step that waits for his answer: nothing of it has happened yet. */
export const waitsForYou = "waits for you";

const looking = new Set(["read", "grep", "glob", "ls", "find", "search"]);

/** The deeds in order as lines; a run of reads and searches folds into one. */
export function deedLines(deeds: readonly Deed[], now: number): DeedLine[] {
  const lines: DeedLine[] = [];
  let run: Deed[] = [];
  const close = () => {
    if (run.length) lines.push(run.length === 1 ? lineOf(run[0] as Deed, now) : folded(run));
    run = [];
  };
  for (const deed of deeds) {
    if (deed.state === "did" && looking.has(deed.tool)) run.push(deed);
    else {
      close();
      lines.push(lineOf(deed, now));
    }
  }
  close();
  return lines;
}

function folded(run: readonly Deed[]): DeedLine {
  const paths = [...new Set(run.filter(({ tool }) => tool === "read").map((deed) => deed.subject))];
  const searches = run.filter(({ tool }) => tool !== "read").length;
  const looked = searches === 1 ? "searched once" : `searched ${searches} times`;
  const read = paths.length === 1 ? `Read ${paths[0]}` : `Read ${paths.length} files`;
  const text = !paths.length ? capital(looked) : searches ? `${read}, ${looked}` : read;
  const names = paths.length > 1 ? paths.map(stem) : [];
  const shown = names.slice(0, 3).join(", ");
  const more = names.length - 3;
  const tail = more > 0 ? `${shown} and ${more} more` : shown;
  return {
    role: "did",
    text: clean(text, 300),
    tail: tail ? [["q", clean(tail, 200)]] : [],
    step: run[0]?.id,
  };
}

function lineOf(deed: Deed, now: number): DeedLine {
  const tail: Span[] = [];
  if (deed.added !== undefined) tail.push(["a", `+${deed.added}`]);
  if (deed.deleted !== undefined) tail.push(["c", `-${deed.deleted}`]);
  if (deed.state === "doing" && deed.since !== undefined && !deed.note)
    tail.push(["q", secondsWords(now - deed.since)]);
  else if (deed.note) tail.push(["q", clean(failedWords(deed), 120)]);
  else if (deed.state === "slip") tail.push(["q", "did not work"]);
  return { role: deed.state, text: deedWords(deed), tail, step: deed.id };
}

/**
 * How a step came out, after its words. One that failed says so in a word, whatever its mark's
 * colour: "exit 1" alone is "failed, exit 1"; "2 failed" and "not allowed" say it already.
 */
function failedWords({ state, note = "" }: Deed) {
  const said = /fail|did not work/i.test(note) || neverBegan(note) || note === stopped;
  return state === "slip" && !said ? `failed, ${note}` : note;
}

/**
 * "Edited src/times.ts", or "Editing src/times.ts" while it is at it or when it was stopped at it.
 * A step that waits for his answer has not begun: "Wants to edit src/times.ts"; and one he said
 * no to never did: "Wanted to edit src/times.ts".
 */
export function deedWords({ tool, subject, state, note }: Deed) {
  if (state === "doing" && note === waitsForYou) return clean(wantsWords(tool, subject), 300);
  if (neverBegan(note)) return clean(wantsWords(tool, subject).replace("Wants", "Wanted"), 300);
  const isDone = state !== "doing" && note !== stopped;
  if (tool === fileChange) return clean(changeWords(isDone ? "Changed" : "Changing", subject), 300);
  return clean(capital(stepWords(tool, subject, isDone)), 300);
}

function neverBegan(note: string | undefined) {
  return note === notAllowed || note === skipped;
}

/** What each step is called before it is taken: "run", "edit", "search for". */
const toDo: Readonly<Record<string, string>> = {
  read: "read",
  glob: "look for",
  grep: "search for",
  ls: "look in",
  find: "look for",
  search: "search for",
  web_search: "search the web for",
  web_fetch: "open",
  tool_search: "look for a tool",
  skill: "follow the skill",
  edit: "edit",
  write: "write",
  patch: "edit",
  "multi-edit": "edit",
  todo_write: "write its list",
  plan: "make a plan",
  bash: "run",
  delegate: "hand on",
};

/**
 * The tool a program's request to change files it has not listed yet is asked as: Codex names
 * the folder they are in, or nothing. It is a change of files, not a tool of some other name.
 */
const fileChange = "file_change";
function changeWords(verb: string, subject: string) {
  const folder = subject.replace(/\s+/g, " ").trim();
  return folder ? `${verb} files in ${folder}` : `${verb} files`;
}

/** "Wants to run bun test": what a step that waits for his answer would do. */
export function wantsWords(tool: string, subject: string) {
  if (tool === fileChange) return changeWords("Wants to change", subject);
  const verb = toDo[tool] ?? `use ${toolName(tool)}`;
  const what = stepOf(tool).alone ? "" : subject.replace(/\s+/g, " ").trim();
  return what ? `Wants to ${verb} ${what}` : `Wants to ${verb}`;
}

export function secondsWords(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** One row of the log: every step stands alone there, with how long it took. */
export function logRow(turn: number, index: number, deed: Deed) {
  const took =
    deed.ms === undefined
      ? ""
      : deed.ms < 10_000
        ? `${(deed.ms / 1000).toFixed(1)} s`
        : secondsWords(deed.ms);
  const note = [deed.note, took].filter(Boolean).join(" · ");
  return ["run", turn, index, deed.state, deedWords(deed), clean(note, 160)].join("\t");
}

const outputLines = 2_000;

export function logOutput(turn: number, index: number, deed: Deed) {
  const lines = deed.output?.length ? deed.output : ["No output."];
  const shown = lines
    .slice(-outputLines)
    .map((line) => clean(line.replaceAll("\t", "    "), 2_000));
  if (lines.length > outputLines)
    shown.unshift(`The last ${outputLines} of ${lines.length} lines.`);
  return ["run-output", turn, index, shown.join("\x1f")].join("\t");
}

/** Going to a folder first is no deed; the request for a command still shows all of it. */
const intoFolder = /^cd (?:"[^"]+"|'[^']+'|[^\s;&|"']+) (?:&&|;) (?=\S)/;

/**
 * What the engine says of one tool call, as a deed. `asked`: a request for this call waits for
 * his answer. The engine's own calls say so themselves (`asking`); a program's own step is told
 * as started while its request waits, and only the list of waiting requests knows better.
 */
export function deedOf(
  given: ToolRun,
  ms = given.durationMs,
  turnIsOver = false,
  asked = false,
): Deed {
  // No step outlives its turn: one that never ended was cut off with the engine it ran on.
  // One whose request still waits has not even begun: the turn it belongs to cannot be over,
  // whatever the window has or has not heard of that turn's start.
  const cut = turnIsOver && !asked && (given.phase === "running" || given.phase === "proposed");
  const run: ToolRun = cut ? { ...given, phase: "failed", stopped: true } : given;
  const step = {
    id: run.callId,
    tool: run.name,
    subject: run.name === "bash" ? run.subject.replace(intoFolder, "") : run.subject,
    output: run.detail,
  };
  if (run.phase === "skipped") return { ...step, state: "slip", note: skipped };
  const running = run.phase === "running" || run.phase === "proposed" || run.phase === "asking";
  // A request stands for this call until it is answered, whatever else the engine has said of the
  // call meanwhile: a program's own step is told as started while its request still waits.
  const waits = running && (run.phase === "asking" || run.ask !== undefined || asked);
  const since = run.startedAt === undefined ? Number.NaN : Date.parse(run.startedAt);
  const slipped = run.phase === "failed" || run.phase === "refused" || run.stopped === true;
  return {
    ...step,
    state: running ? "doing" : slipped ? "slip" : "did",
    since: running && Number.isFinite(since) ? since : undefined,
    ms: running ? undefined : ms,
    note: waits
      ? waitsForYou
      : run.phase === "refused"
        ? notAllowed
        : run.stopped
          ? stopped
          : slipped
            ? (run.exitNote ?? "did not work")
            : passed(run),
  };
}

/** A test run says how many passed when its output does. */
function passed(run: ToolRun) {
  if (run.name !== "bash") return undefined;
  for (const line of (run.detail ?? []).slice(-12)) {
    const count = /^\s*(\d+) pass(?:ed)?\b/.exec(line)?.[1];
    if (count) return `${count} passed`;
  }
  return undefined;
}

function stem(path: string) {
  const name = path.split(/[\\/]/).at(-1) ?? path;
  return name.replace(/\.[^.]+$/, "") || name;
}

function capital(words: string) {
  return words.charAt(0).toUpperCase() + words.slice(1);
}
