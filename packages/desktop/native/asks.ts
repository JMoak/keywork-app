import { isDeepStrictEqual } from "node:util";
import { type ConsoleClient, toolSubject } from "@keywork-app/client";
import type {
  AnswerOutcome,
  Question as AskedQuestion,
  PendingAsk,
  QuestionRefusal,
} from "@keywork-app/protocol";
import { toolName } from "../../habitat/src/creature/steps.ts";
import { engineOffers, type Offer, offerFields, offersShown, programOffers } from "./programs.ts";
import { askQuestions, type Question, questionFrame } from "./questions.ts";
import { clean } from "./source.ts";

export type AskClient = Pick<ConsoleClient, "asks" | "answerAsk"> &
  Partial<Pick<ConsoleClient, "answerWith" | "answerQuestions" | "session">>;

/**
 * The requests of one job, one at a time: its own and those of the helpers it sent off. `showing`
 * hears of the one that stands, so that the change it asks for can be seen beside it.
 */
export function makeAsks(
  client: AskClient,
  sessionId: string,
  turn: number,
  emit: (line: string) => void,
  showing: (ask: PendingAsk | undefined) => void = () => {},
) {
  let shown: PendingAsk | undefined;
  let sequence = 0;
  let revision = 0;
  let answering = false;
  let closed = false;
  let questions: ReturnType<typeof askQuestions> | undefined;
  let questionSerial = 0;
  const parents = new Map<string, Promise<string | undefined>>();
  /** Every request of this job that waits, the one on show and any behind it. */
  let waiting: readonly PendingAsk[] = [];

  function notice(text: string) {
    if (!closed) emit(["notice", turn, text].join("\t"));
  }

  function display(ask: PendingAsk | undefined) {
    if (closed || isDeepStrictEqual(shown, ask)) return;
    const stood = shown !== undefined && !shown.questions?.length;
    shown = structuredClone(ask);
    if (questions) {
      questions.close();
      questions = undefined;
      emit(questionFrame(turn, ++questionSerial));
    }
    if (ask && !ask.questions?.length)
      emit(askFrame(turn, ++sequence, review(ask), offersOf(ask), ask.reason));
    else if (stood) emit(askFrame(turn, ++sequence, ""));
    if (ask?.questions?.length) question(ask, ask.questions);
    showing(ask);
  }

  function question(ask: PendingAsk, asked: readonly AskedQuestion[]) {
    const next = () => ++questionSerial;
    questions = askQuestions(
      asked.map(questionOf),
      turn,
      emit,
      (answers) => {
        questions = undefined;
        const given = answers.map(({ taken }, at) => [asked[at]?.id ?? "", taken] as const);
        void answerWith(ask, () => client.answerQuestions?.(ask.callId, Object.fromEntries(given)));
      },
      next,
    );
  }

  async function refresh() {
    const version = ++revision;
    if (closed || answering) return;
    try {
      const pending = await client.asks();
      const mine: PendingAsk[] = [];
      for (const ask of pending) if (await isOfThisJob(ask.sessionId)) mine.push(ask);
      if (version !== revision) return;
      const open = mine.filter((ask) => uniqueCall(pending, ask));
      const changed = callsOf(open) !== callsOf(waiting);
      waiting = open;
      display(open.find(({ carried }) => !carried) ?? open[0]);
      // The steps they are about wait with them, whichever is on show.
      if (changed) showing(shown);
    } catch {
      if (version !== revision) return;
      waiting = [];
      display(undefined);
      notice("Could not check pending requests. Refresh to try again.");
    }
  }

  async function isOfThisJob(id: string) {
    const passed = new Set<string>();
    for (let at: string | undefined = id; at && !passed.has(at); at = await parentOf(at)) {
      if (at === sessionId) return true;
      passed.add(at);
    }
    return false;
  }

  function parentOf(id: string) {
    const known = parents.get(id);
    if (known) return known;
    const read = Promise.resolve(client.session?.(id)).then(
      (detail) => detail?.parentSession,
      () => undefined,
    );
    parents.set(id, read);
    return read;
  }

  /** Answers with the choice at `place` in the list the request was shown with. */
  async function answer(id: number, place: number, note?: string) {
    if (!shown || shown.questions?.length || id !== sequence) return;
    const { callId, choices } = shown;
    const offer = offersShown(offersOf(shown))[place];
    if (!offer) return;
    const picked = choices?.find((choice) => choice.id === offer.id);
    if (picked) {
      const said = picked.verdict === "denied" ? note : undefined;
      return answerWith(shown, () => client.answerWith?.(callId, picked, said));
    }
    if (offer.plain === "allow")
      return answerWith(shown, () => client.answerAsk(callId, "granted", "once"), "Allowed once.");
    const deny = () =>
      note
        ? client.answerAsk(callId, "denied", undefined, undefined, note)
        : client.answerAsk(callId, "denied");
    return answerWith(shown, deny, "Denied.");
  }

  async function answerWith(
    expected: PendingAsk,
    submit: () => Promise<AnswerOutcome | QuestionRefusal> | undefined,
    done?: string,
  ) {
    if (closed || answering) return;
    const version = ++revision;
    answering = true;
    let submitted = false;
    try {
      // It is answered as far as he is concerned: its step waits no longer.
      waiting = waiting.filter(({ callId }) => callId !== expected.callId);
      display(undefined);
      const pending = await client.asks();
      if (closed) return;
      const current = uniqueCall(pending, expected);
      if (version !== revision || !isDeepStrictEqual(current, expected)) {
        notice("The request changed. No answer was sent.");
        return;
      }
      submitted = true;
      const outcome = await submit();
      if (outcome === "settled") {
        if (done) notice(done);
      } else if (typeof outcome === "object") notice(clean(outcome.detail, 400));
      else notice("This request is no longer pending.");
    } catch {
      notice(
        submitted
          ? "The answer could not be confirmed. Check the conversation before trying again."
          : "Could not verify this request. No answer was sent.",
      );
    } finally {
      answering = false;
      await refresh();
    }
  }

  return {
    refresh,
    answer,
    /**
     * The requests that wait, for the steps they are about: a request and its step are one
     * tool call, so they share its id. `own` says the request is this conversation's and not
     * a helper's, whose step stands in the helper's conversation.
     */
    waiting: () =>
      waiting
        .filter(({ questions }) => !questions?.length)
        .map(({ callId, tool, sessionId: from }) => ({ callId, tool, own: from === sessionId })),
    /** Whether anything waits on him here, a request or a question. */
    asks: () => waiting.length > 0,
    reply(serial: number, picks: readonly number[], own: string | undefined) {
      questions?.reply(serial, picks, own);
    },
    dispose() {
      closed = true;
      revision++;
      waiting = [];
      shown = undefined;
      questions = undefined;
    },
  };
}

function callsOf(asks: readonly PendingAsk[]) {
  return asks.map(({ callId }) => callId).join("\n");
}

/** The program's own choices, else the engine's two. */
function offersOf({ choices }: PendingAsk): readonly Offer[] {
  return choices?.length ? programOffers(choices) : engineOffers;
}

function questionOf({ header, text, choices, many, free }: AskedQuestion): Question {
  return {
    header: header ?? "",
    text,
    several: many === true,
    // One without choices can only be answered in words.
    own: free === true || choices.length === 0,
    choices: choices.slice(0, choicesShown).map(({ label, detail }) => ({
      name: label,
      ...(detail && { note: detail }),
    })),
  };
}
const choicesShown = 12;

/**
 * One request for the window: its sheet, then what is asked ("asks to read") apart from
 * what it is about ("invitation.md"), so the window never parses the question itself; how many
 * more lines the sheet has than that; the choices offered for it; and why the program asks, when
 * it says.
 */
export function askFrame(
  turn: number,
  sequence: number,
  text: string,
  offers: readonly Offer[] = [],
  reason?: string,
) {
  const fields: (string | number)[] = ["ask", turn, sequence, text];
  if (text) fields.push(...askParts(text), ...offerFields(offers));
  if (text && reason?.trim()) fields.push(clean(reason.trim(), 400));
  return fields.join("\t");
}

/** The headings a sheet puts over what the request is about. */
const subjects: ReadonlySet<string> = new Set(["Command", "File", "Tool", "Folder"]);

/**
 * What a sheet asks and what it is about. The card shows all of the command, file or address, in
 * its own lines, so that is taken whole from under the sheet's first heading and not from its
 * first line, which names it in one line and may shorten it; and `more` counts the lines the
 * sheet has beyond it (a file's old and new text, what else the call carries).
 */
export function askParts(sheet: string): [verb: string, subject: string, more: number] {
  const lines = sheet.split("\x1f");
  const match = /^(asks to \S+) (.+)$/su.exec(lines[0] ?? "");
  const [verb, named] = match?.[1] && match[2] ? [match[1], match[2]] : ["asks", lines[0] ?? ""];
  const heading = lines.findIndex(
    (line, at) => at > 0 && lines[at - 1] === "" && subjects.has(line),
  );
  let end = heading + 1;
  while (heading >= 0 && (lines[end]?.startsWith("│ ") || lines[end] === "│")) end++;
  if (heading < 0 || end === heading + 1) return [verb, named, 0];
  const whole = lines.slice(heading + 1, end).map((line) => line.slice(2));
  const more = lines.slice(end).filter((line) => line.trim() !== "").length;
  // A change of files is asked for by its folder: the card says "asks to change files in" and
  // shows the folder whole.
  const asks = lines[heading] === "Folder" ? `${verb} files in` : verb;
  return [asks, whole.join("\x1f"), more];
}

function uniqueCall(pending: readonly PendingAsk[], expected: PendingAsk) {
  const same = pending.filter((ask) => ask.callId === expected.callId);
  return same.length === 1 ? same[0] : undefined;
}

/** How much of a command or path the card's own line names: about what its six lines hold. */
const named = 480;
/** How much of a request the window takes. */
const sheetLimit = 11_500;

/** The whole of a request as he reads it before he answers: what it does, and to what. */
export function review(ask: PendingAsk): string {
  const { tool, preview, reason, carried, choices } = ask;
  const args = fieldsOf(ask.arguments);
  const about = tool === "bash" ? "command" : tool === fileChange ? "root" : "path";
  // A change of files Codex asks leave for before it says which files: it names their folder,
  // or nothing.
  const folder = tool === fileChange ? plainWords(args.root) : "";
  const subject =
    tool === fileChange
      ? folder
        ? `files in ${folder}`
        : "files"
      : (verbs.has(tool) && (plainWords(args[about]) || preview?.path)) || otherSubject(tool, args);
  const verb = tool === fileChange ? "change" : (verbs.get(tool) ?? "use");
  const lines = [
    `asks to ${verb} ${shortened(shown(subject.replace(/\s+/g, " ").trim()), tool)}`,
    askedWords(ask.askedAt),
    ...(reason ? [shown(reason)] : []),
    // A program says itself what its choices mean.
    ...(choices?.length
      ? []
      : [
          carried
            ? "Pending from before a restart. Allow once runs this call and resumes the conversation."
            : "Allow once applies only to this call.",
        ]),
    ...(tool === fileChange
      ? folder
        ? ["", "Folder", ...quoted(folder)]
        : []
      : ["", tool === "bash" ? "Command" : verbs.has(tool) ? "File" : "Tool", ...quoted(subject)]),
  ];
  for (const [key, value] of Object.entries(args))
    if (key !== about) lines.push("", ...argumentLines(key, value).map((line) => `│ ${line}`));
  if (preview) {
    const { path, before, after } = preview;
    lines.push(
      ...["", "File", ...quoted(path), "", "Before"],
      ...(before === null ? ["New file"] : quoted(before)),
      ...["", "After", ...quoted(after)],
    );
  }
  return clipped(lines).join("\x1f");
}

/** The tool a program's request to change files it has not listed yet is asked as. */
const fileChange = "file_change";

const verbs: ReadonlyMap<string, string> = new Map([
  ["bash", "run"],
  ["read", "read"],
  ["write", "write"],
  ["edit", "edit"],
]);

function otherSubject(tool: string, args: Fields) {
  return [toolName(tool), toolSubject(args)].filter(Boolean).join(" · ") || "a tool";
}

function askedWords(askedAt: string) {
  const asked = new Date(askedAt);
  if (!Number.isFinite(asked.getTime())) return "Asked just now";
  if (asked.getTime() > Date.now()) return "Asked just now";
  const [hours, minutes] = [asked.getHours(), asked.getMinutes()];
  return `Asked ${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** A command keeps its start, a path its end, where the file's own name is. */
function shortened(words: string, tool: string) {
  const letters = [...words];
  if (letters.length <= named) return words;
  return tool === "bash"
    ? `${letters.slice(0, named - 1).join("")}…`
    : `…${letters.slice(1 - named).join("")}`;
}

function clipped(lines: readonly string[]) {
  let room = sheetLimit;
  const kept: string[] = [];
  for (const line of lines) {
    if (line.length + 1 > room) {
      const words = [...line].slice(0, Math.max(0, room - 1)).join("");
      return [...kept, `${words}…`, "", "The request goes on. This is as much as fits here."];
    }
    kept.push(line);
    room -= line.length + 1;
  }
  return kept;
}

type Fields = Readonly<Record<string, unknown>>;

function fieldsOf(args: unknown): Fields {
  return args && typeof args === "object" && !Array.isArray(args) ? (args as Fields) : {};
}

function plainWords(value: unknown) {
  return typeof value === "string" && value.trim() ? value : "";
}

/** Characters that would hide or reorder what stands beside them are named instead. */
function shown(value: string) {
  return value.replace(
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    (character) => `<U+${character.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}>`,
  );
}

function quoted(value: string) {
  return value
    .split("\n")
    .map((line) => `│ ${shown(line.replace(/\r/g, "␍").replace(/\t/g, "␉"))}`);
}

function argumentLines(key: string, value: unknown): string[] {
  const name = shown(key);
  if (typeof value === "string") return [name, ...quoted(value)];
  if (value === null || typeof value !== "object") return [name, `│ ${String(value)}`];
  return [
    name + (Array.isArray(value) ? " []" : " {}"),
    ...Object.entries(value).flatMap(([child, item]) =>
      argumentLines(child, item).map((line) => `│ ${line}`),
    ),
  ];
}
