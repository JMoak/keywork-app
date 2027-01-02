import {
  type ConsoleClient,
  closesTurn,
  type EndingEntry,
  emptyProjection,
  endingLines,
  hasReplyText,
  historyEnvelopes,
  PromptRefusal,
  project,
  projectAll,
  replayBase,
  type SessionProjection,
  type ToolRun,
  type UserEntry,
} from "@keywork-app/client";
import {
  type BusEnvelope,
  type EffortLevel,
  isServedRefusal,
  type QueuedPrompt,
  type SendBehavior,
  type SessionDetail,
  type ToolPreview,
} from "@keywork-app/protocol";
import { answerLine, reachLine } from "../../ui/src/page/origin.ts";
import { candidateOf } from "../../ui/src/shell/models.ts";
import { makeAsks } from "./asks.ts";
import {
  type ChangedRow,
  changeFrame,
  changesFrame,
  countsOf,
  type HunkRow,
  hunkRows,
} from "./changes.ts";
import {
  type Deed,
  deedLines,
  deedOf,
  logOutput,
  logRow,
  type Span,
  secondsWords,
} from "./deeds.ts";
import type { createDoings } from "./doings.ts";
import { ear } from "./follow.ts";
import { firstChanged } from "./out.ts";
import {
  type DraftFile,
  type Drafts,
  type ImageReference,
  noDrafts,
  type Pictures,
  type PromptImage,
  pathDigits,
  picturePath,
  pictureRefusals,
  pictureWords,
  referencesIn,
  type Shown,
  whyNoPictures,
} from "./pictures.ts";
import { album, type Kept, noKept, nowhere } from "./pictures-kept.ts";
import { looksAgain } from "./returning.ts";
import { type Contact, clean } from "./town.ts";

export type TalkClient = Pick<
  ConsoleClient,
  "creatures" | "creature" | "events" | "session" | "prompt" | "asks" | "answerAsk"
> &
  Partial<
    Pick<
      ConsoleClient,
      | "changes"
      | "changedFile"
      | "abort"
      | "setModel"
      | "setEffort"
      | "setMode"
      | "answerWith"
      | "answerQuestions"
      | "picture"
      | "cancelQueued"
    >
  > & {
    /**
     * Sends his words with the pictures that ride with them; the words may then be empty. The
     * answer names each picture the engine took, in the order they were sent. Without a way said
     * they wait behind the work at hand, as words alone do.
     */
    promptWith?(
      id: string,
      text: string,
      images: readonly PromptImage[],
      behavior?: SendBehavior,
    ): Promise<Prompted>;
  };

/** How a prompt with pictures was taken. */
export interface Prompted {
  readonly outcome: Awaited<ReturnType<ConsoleClient["prompt"]>>;
  readonly images: readonly ImageReference[];
}
export type Emit = (line: string) => void;
const streamPaintMs = 100;
export const changedDestination =
  "Your choice changed. Check the job and model before sending. Draft kept.";
const uncertain = "Delivery unconfirmed. Check the conversation before sending again.";

/**
 * How his words reach a job that is at work: into the work now, as Enter does in the agent
 * programs' own windows, or kept until it is done with what it is at. A job at rest takes both
 * the same way: it starts on them.
 */
export type Way = "now" | "later";

/** What the engine is asked for each way. Nothing else of his ever reaches a job at work. */
const behaviorOf: Readonly<Record<Way, SendBehavior>> = { now: "steer", later: "queue" };

/** What stands beside his name on words the engine holds, for each way they were sent. */
export const waitingWords: Readonly<Record<Way, string>> = {
  later: "waits until this is done",
  now: "goes into the work now",
};

/** What the line by the message box says once the engine has taken words sent to a job at work. */
export function sentWords(way: Way, name: string) {
  return way === "now"
    ? `Your message goes into ${possessive(clean(name))} work now.`
    : `Your message waits until ${clean(name)} is done with this.`;
}

function possessive(name: string) {
  return `${name}'s`;
}

/** Why a message that waited could not be taken back. */
export const notTakenBack = {
  gone: "That message was no longer waiting. Nothing was taken back.",
  unsure: "Could not take it back. Check the conversation.",
} as const;

export type ChatLine = {
  role:
    | "user"
    | "assistant"
    | "status"
    | "failure"
    | "notice"
    | "doing"
    | "did"
    | "slip"
    /** Words of his the engine holds: they stand under everything that was said and done. */
    | "waiting";
  text: string;
  /** What stands beside the speaker's name, or after a deed's words. */
  tail?: readonly Span[];
  /** The pictures that went with words of his: where each file is, or no path while it is not. */
  pictures?: readonly Shown[];
  /** The step a line of work stands for in the log, as the log knows it. */
  step?: string | undefined;
  /**
   * The number the window takes waiting words back by. Words that are on their way into the work
   * have none: nothing takes those back.
   */
  waits?: number | undefined;
};

/** Words of his the engine holds until it takes them up, as the conversation shows them. */
export interface Waiting {
  readonly text: string;
  readonly pictures: readonly Shown[];
  readonly way: Way;
  /** The number they are taken back by; none for words on their way into the work. */
  readonly number?: number | undefined;
}

/** What the town hears of the open conversation. */
export type Hearing = ReturnType<typeof createDoings>;

/** One open conversation, as the window's acts reach it. */
export interface Talk {
  /**
   * `pictures` are the files that ride with his words, as the window named them; one it named badly
   * comes as undefined. With pictures the words may be empty. `way` is how they reach a job that
   * is at work; without one they wait until it is done with what it is at.
   */
  send(
    serial: number,
    text: string | undefined,
    pictures?: readonly (string | undefined)[],
    way?: Way,
  ): void;
  /** Takes back words that wait, by the number the conversation showed them with. */
  back?(number: number): void;
  /** The desk heard on another stream of this job's server what waits here. */
  waits?(held: Held): void;
  /** Answers a request with the choice at that place in the list it was shown with. */
  answer(serial: number, place: number, note?: string): void;
  /** Answers a question: the choices he took, and his own words. */
  reply(serial: number, picks: readonly number[], own: string | undefined): void;
  write(on: boolean): void;
  stop(): void;
  change(index: number): void;
  /**
   * The changed file at that place of the list of that revision, for what opens it outside the
   * window: its path as the job names it, its first changed line where its lines were read (else
   * 0), and whether it only waits for his answer and may not be on the disk. None where the list
   * has changed since.
   */
  changed?(revision: number, index: number): Changed | undefined;
  run(index: number): void;
  /** A picker changed what it works with: read that again. */
  reread?(): void;
  dispose(): void;
}

/** A changed file as it leaves the window. */
export interface Changed {
  readonly path: string;
  readonly line: number;
  readonly waits: boolean;
}

/** What a conversation knows of its job beyond its lines. */
export interface TalkFacts {
  readonly running: boolean;
  /** The model it works on, as the engine names it; undefined until known. */
  readonly model?: string | undefined;
  readonly effort?: EffortLevel | undefined;
  readonly mode?: string | undefined;
}

/** What the desk knows of a job that its conversation does not say. */
export interface TalkSetting {
  /** Since when it has been at work, for one opened in the middle of a turn. */
  readonly workingSince?: () => number | undefined;
  readonly modelName?: (reference: string) => string;
  /** Told when the engine went away, by a desk that opens the conversation again itself. */
  readonly gone?: () => void;
  /** The window's draft pictures; without them none can be sent. */
  readonly drafts?: Drafts;
  /** Where the pictures of his messages are kept; without it they are named and not shown. */
  readonly kept?: Kept;
  /** The words this job was just started with at home, when pictures went with them. */
  readonly began?: Began | undefined;
  /**
   * Whether an agent program works the model the job is on, and takes words into its work
   * itself. Where the engine works the job, or nothing says, his words only ever wait.
   */
  readonly program?: (model: string | undefined) => boolean;
  readonly beforeSend?: (model: string | undefined) => string | undefined;
  readonly pickRevision?: () => number;
  /** What the desk last heard waits here, from before this conversation was opened. */
  readonly waited?: Held | undefined;
  /** Told what waits here whenever the conversation hears of it. */
  readonly waits?: (held: Held) => void;
}

/**
 * What the engine holds of his words behind a job's work, and the event of its server that said
 * so: of two tellings the one with the later event is the newer.
 */
export interface Held {
  readonly queued: readonly QueuedPrompt[];
  readonly at: number;
}

/**
 * Words of his on their way with pictures: sent from this window, and not yet told by the engine.
 * A ride is one send and is known by nothing else: its pictures are the ones that send read, the
 * names the engine gave them are the ones in the answer to that send, and it has arrived when the
 * first turn after it starts with exactly those pictures. Its words decide none of that.
 */
export interface Ride {
  /** The send it is, as the window numbered it; 0 for words sent from home. */
  readonly serial: number;
  readonly text: string;
  /** The last event of the conversation heard before he sent them: their turn starts after it. */
  readonly after: number;
  /** Where each picture's file is now: its draft, and then the kept one. */
  pictures: readonly Shown[];
  /** The drafts, until each is kept under the name the engine gave it. */
  drafts?: Pictures | undefined;
  /** The pictures as the engine's answer to this send named them; undefined until it is in. */
  named?: readonly ImageReference[] | undefined;
}

/** Words sent from home with pictures, and whether their turn began at once or waits its turn. */
export interface Began {
  readonly text: string;
  readonly queued: boolean;
  /** The drafts they were sent from, which stay until each picture is kept. */
  readonly drafts: Pictures;
  /** The names the engine gave the pictures, where its answer said them. */
  readonly named: readonly ImageReference[];
}

/** Which of his words pictures went with, as the engine told it. */
export type Told = ReadonlyMap<UserEntry, readonly ImageReference[]>;

/**
 * The longest line of the window's: his words at their longest, and room for the pictures' paths,
 * with enough to spare that one picture too many is refused in words and not in silence.
 */
const longestLine = 48_200 + 16 * (pathDigits + 1);

/**
 * The window's acts on the open job. Each names the turn it was made in: a job opened or left since
 * then has a later turn, so an act that arrives late reaches nothing.
 */
export function makeTalk(open: (job: string, turn: number) => Talk | undefined, left = () => {}) {
  let turn = 0;
  let selected: Talk | undefined;
  let disposed = false;

  function receive(line: string) {
    if (disposed || line.length > longestLine) return;
    const [verb, request, ...args] = line.split(" ");
    if (!positive(request)) return;
    if (verb === "job-open" || verb === "home") {
      if (Number(request) <= turn) return;
      const [job] = args;
      if (verb === "home" ? args.length : args.length !== 1 || !/^[0-9a-f]{64}$/.test(job ?? ""))
        return;
      take(Number(request), job);
      return;
    }
    if (!selected || request !== String(turn)) return;
    const [id, value, own] = args;
    if (verb === "stop" && !args.length) selected.stop();
    if (verb === "talk-draft" && args.length === 1 && (id === "1" || id === "0"))
      // The composer holds a draft for the open conversation, or has just emptied.
      selected.write(id === "1");
    if ((verb === "change-open" || verb === "run-open") && args.length === 1) {
      if (!id || !/^(0|[1-9]\d{0,4})$/.test(id)) return;
      if (verb === "change-open") selected.change(Number(id));
      else selected.run(Number(id));
    }
    if (!positive(id)) return;
    if (verb === "question-answer" && args.length === 3) {
      const picks = value === "-" ? [] : (value ?? "").split(",");
      if (picks.length > 20 || !picks.every((pick) => /^(0|[1-9]\d?)$/.test(pick))) return;
      const words = own === "-" ? undefined : draft(own);
      if (own !== "-" && words === undefined) return;
      selected.reply(Number(id), picks.map(Number), words);
    }
    if (verb === "talk-answer" && value !== undefined && /^\d$/.test(value) && args.length < 4) {
      const note = own === undefined || own === "-" ? undefined : draft(own);
      if (note === undefined && own !== undefined && own !== "-") return;
      selected.answer(Number(id), Number(value), note);
    }
    if (verb === "talk-back" && args.length === 1) {
      selected.back?.(Number(id));
      return;
    }
    // `talk-send` is what it always was: his words wait behind work at hand. `talk-now` gives
    // them to a job in the middle of its work.
    const way = verb === "talk-now" ? "now" : verb === "talk-send" ? "later" : undefined;
    if (!way) return;
    if (args.length > 2) {
      // After his words comes each picture that rides with them.
      const files = args.slice(2).map((file) => picturePath(file));
      if (way === "now") selected.send(Number(id), wordsBeside(value), files, way);
      else selected.send(Number(id), wordsBeside(value), files);
      return;
    }
    if (args.length !== 2) return;
    if (way === "now") selected.send(Number(id), draft(value), [], way);
    else selected.send(Number(id), draft(value));
  }

  function take(next: number, job: string | undefined) {
    selected?.dispose();
    selected = undefined;
    turn = next;
    if (job) selected = open(job, turn);
    else left();
  }

  return {
    receive,
    /** A job the reader opens itself, once the window's words became one. */
    opened(next: number, talk: Talk) {
      selected?.dispose();
      turn = next;
      selected = talk;
    },
    turn: () => turn,
    reread: () => selected?.reread?.(),
    dispose() {
      disposed = true;
      selected?.dispose();
      selected = undefined;
    },
  };
}

/**
 * `placeOf` says where the log keeps a step. A line of work whose step has a place carries it
 * after its tail, as a span the window does not show (`s12`): a press on the line opens the log
 * there.
 */
export function chatFrame(
  turn: number,
  ready: boolean,
  name: string,
  lines: readonly ChatLine[],
  placeOf?: (step: string) => number | undefined,
) {
  const placed = (step: string | undefined) => {
    const place = step === undefined ? undefined : placeOf?.(step);
    return place === undefined ? [] : [`s${place}`];
  };
  // Waiting words carry the number they are taken back by where a step carries its place.
  const numbered = (waits: number | undefined) => (waits === undefined ? [] : [`s${waits}`]);
  const fields = lines.flatMap(({ role, text, tail, step, waits }) => [
    role,
    [tailField(tail), ...(role === "waiting" ? numbered(waits) : placed(step))]
      .filter(Boolean)
      .join("\x1e"),
    text.replaceAll("\n", "\x1f"),
  ]);
  const frame = ["chat", turn, ready ? 1 : 0, clean(name), lines.length, ...fields];
  return [...frame, ...picturesFields(lines)].join("\t");
}

/** What the creature said in a `chat` line: each of its replies as it wrote it, in their order. */
export function repliesIn(frame: string): string[] {
  const fields = frame.split("\t");
  const count = Number(fields[4]) || 0;
  const said: string[] = [];
  for (let at = 0; at < count; at++)
    if (fields[5 + at * 3] === "assistant")
      said.push((fields[7 + at * 3] ?? "").replaceAll("\x1f", "\n"));
  return said;
}

/**
 * What follows a conversation's lines when pictures went with any of his words, and only then: how
 * many lines have pictures, and for each its place among the lines (from nought), how many pictures
 * it has, and each picture's file, width and height. A picture that is not at hand has an empty
 * file; a size the file does not say is 0.
 */
function picturesFields(lines: readonly ChatLine[]) {
  const withAny = lines.flatMap(({ pictures }, at) =>
    pictures?.length
      ? [
          [
            at,
            pictures.length,
            ...pictures.flatMap((one) => [clean(one.path), one.width, one.height]),
          ],
        ]
      : [],
  );
  return withAny.length ? [withAny.length, ...withAny.flat()] : [];
}

export function tailField(tail: readonly Span[] | undefined) {
  return (tail ?? []).map(([tone, text]) => tone + clean(text)).join("\x1e");
}

/**
 * Keeps the seconds of the line at the foot counting without sending the conversation again. Only
 * words of his that wait stand under that line.
 */
export function counting(turn: number, emit: Emit) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let shown = "";
  const foot = (lines: readonly ChatLine[]) => lines.findLast(({ role }) => role !== "waiting");
  return (lines: () => readonly ChatLine[]) => {
    clearInterval(timer);
    timer = undefined;
    const last = foot(lines());
    if (last?.role !== "doing" || !last.tail?.length) return;
    shown = tailField(last.tail);
    timer = setInterval(() => {
      const next = tailField(foot(lines())?.tail);
      if (next !== shown) emit(["doing", turn, next].join("\t"));
      shown = next;
    }, 250);
  };
}

/** The steps of one conversation in the log, each keeping the place it first took. */
export function stepLog(turn: number, emit: Emit) {
  const places = new Map<string, number>();
  const sent: string[] = [];
  const held: Deed[] = [];
  return {
    /** Gives each step its place, in this order, before anything is said of it. */
    settle(ids: readonly string[]) {
      for (const id of ids)
        if (!places.has(id) && places.size < stepLimit) places.set(id, places.size);
    },
    place: (id: string) => places.get(id),
    publish(steps: readonly (readonly [id: string, deed: Deed])[]) {
      for (const [id, deed] of steps) {
        const index = places.get(id) ?? places.size;
        if (index >= stepLimit) return;
        places.set(id, index);
        held[index] = deed;
        const line = logRow(turn, index, deed);
        if (sent[index] !== line) emit(line);
        sent[index] = line;
      }
    },
    open(index: number) {
      const deed = held[index];
      if (deed) emit(logOutput(turn, index, deed));
    },
  };
}
const stepLimit = 2_000;

export function liveTalk(
  client: TalkClient,
  contact: Contact,
  /** The conversation this job happens in: the creature's own, or one of its threads. */
  id: string,
  turn: number,
  emit: Emit,
  hearing?: Hearing,
  facts: (facts: TalkFacts) => void = () => {},
  {
    workingSince = () => undefined,
    modelName = (reference) => reference,
    gone,
    drafts = noDrafts,
    kept = noKept,
    began,
    program = () => false,
    beforeSend,
    pickRevision = () => 0,
    waited,
    waits: tellWaits = () => {},
  }: TalkSetting = {},
): Talk {
  const controller = new AbortController();
  const { signal } = controller;
  const { name, slug } = contact;
  const asks = makeAsks(client, id, turn, emit, (ask) => {
    // The step a request is about reads as waiting from now, or no longer.
    repaint();
    if (previewed === ask?.preview) return;
    previewed = ask?.preview;
    showChanges();
  });
  const heard = hearing && ear(hearing);
  const log = stepLog(turn, emit);
  const count = counting(turn, emit);
  let last = 0;
  let pending: number | undefined;
  let ready = false;
  let painted = "";
  let redraw: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let state = emptyProjection;
  let model: string | undefined;
  let effort: EffortLevel | undefined;
  let mode: string | undefined;
  /** The turn at hand is only known from the list of jobs; none of it was heard. */
  let unheard = false;
  let cursor = 0;
  let files: readonly ChangedRow[] = [];
  /** The change a request asks for, which stands in the side panel while the request does. */
  let previewed: ToolPreview | undefined;
  const previewRows = () => (previewed ? hunkRows({ ...previewed, truncated: false }) : []);
  let changesRevision = 0;
  /** The changed lines last read, and of which file of which list. */
  let hunks: { revision: number; index: number; rows: readonly HunkRow[] } | undefined;
  // The engine times a step once, live; a replay of the history has lost it. So it has when a
  // step began, which the seconds of one still running count from.
  const durations = new Map<string, number>();
  const startedAt = new Map<string, string>();
  /** Which of his words pictures went with, as the engine's history and events told it. */
  let told: Told = new Map();
  /** His words on their way with pictures, until the engine tells of them itself. */
  let rides: readonly Ride[] = [];
  /** Turns that started with pictures after words of his were sent, and are nobody's yet. */
  let starts: readonly { readonly id: number; readonly pictures: string }[] = [];
  /** The last event heard on the conversation's stream, also one the history had told of already. */
  let heardUpTo = 0;
  let arriving = began;
  /** What the engine holds behind the work at hand, as it last told it, and the event that did. */
  let queue: readonly QueuedPrompt[] = waited?.queued ?? [];
  let queueAt = waited?.at ?? 0;
  /** It is the desk's memory and not this stream's word: it may have moved on unheard. */
  let unsure = queue.length > 0;
  /** The number each waiting message is shown with, and taken back by. */
  const numbers = new Map<string, number>();
  /** The message being taken back; one at a time. */
  let taking: number | undefined;
  const { picture } = client;
  /** Draws again after something that happened by itself: a picture came, or a draft was kept. */
  const repaint = () => {
    try {
      paint();
    } catch {
      unavailable();
    }
  };
  /** One picture of this conversation, by the name the engine gave it; none when it has none. */
  const fetch = picture
    ? async (named: string) => {
        const read = await picture(id, named);
        return read === "missing" ? undefined : read.bytes;
      }
    : undefined;
  const pictures = album(kept, id, fetch, repaint);
  const sent = (serial: number, ok: boolean, text: string) =>
    emit(["sent", turn, serial, ok ? 1 : 0, text].join("\t"));

  function lines(now = Date.now()) {
    const shown = (entry: UserEntry) => pictures.shown(picturesOf(entry, told));
    const { waiting, riding } = standing();
    return transcript(state, name, {
      ...{ now, model: model && modelName(model), durations },
      ...{ rides: riding, shown, waits: waits(), waiting },
    });
  }

  /**
   * What the engine holds of his, each with the number it is taken back by, and the words on their
   * way that it does not hold. Words with pictures that wait are one of each: they stand once, as
   * waiting, with the files they were sent from.
   */
  function standing() {
    const riding = [...rides];
    const waiting = queue.filter(isHis).map((item): Waiting => {
      const named = referencesIn(imagesOf(item));
      // They are the ones a send's answer named; until that answer is in, the ones sent with
      // these words that are of these kinds and sizes.
      const theirs = (one: Ride) =>
        one.named
          ? namesOf(one.named) === namesOf(named)
          : one.text === item.text && one.drafts !== undefined && areThese(one.drafts.files, named);
      const at = named.length ? riding.findIndex(theirs) : -1;
      const [ride] = at < 0 ? [] : riding.splice(at, 1);
      const way: Way = item.behavior === "steer" ? "now" : "later";
      const number = way === "later" ? numberOf(item.id) : undefined;
      return { text: item.text, pictures: ride?.pictures ?? pictures.shown(named), way, number };
    });
    return { waiting, riding };
  }

  function numberOf(id: string) {
    const known = numbers.get(id);
    if (known !== undefined) return known;
    numbers.set(id, numbers.size + 1);
    return numbers.size;
  }

  /**
   * The engine told what waits: in an event of this conversation's own stream, in one the desk
   * heard on another, or in its answer to a message taken back. The desk remembers it.
   */
  function nowWaits(queued: readonly QueuedPrompt[], at = queueAt) {
    queue = queued;
    queueAt = at;
    unsure = false;
    tellWaits({ queued, at });
  }

  /**
   * What the desk remembered may have moved on while nobody listened here. With nothing at work
   * nothing waits. And where the last words he said are those of a remembered message, that one
   * was taken up, and so was every one before it: the engine takes them in their order.
   */
  function doubt() {
    if (!unsure) return;
    const last = state.entries.findLast(
      (entry): entry is UserEntry => entry.kind === "user" && isHis(entry),
    );
    const taken = queue.findLastIndex(({ text }) => text === last?.text);
    if (state.turn && taken < 0) return;
    queue = state.turn ? queue.slice(taken + 1) : [];
    unsure = queue.length > 0;
    tellWaits({ queued: queue, at: queueAt });
  }
  /** The steps of this conversation that wait for his answer to a request. */
  function waits() {
    return waitingSteps(
      runsOf(state).map(({ run }) => run),
      asks.waiting(),
    );
  }

  /** Words with pictures are on their way from the moment he sends them. */
  function ride(serial: number, text: string, sent: Pictures): Ride {
    const after = Math.max(heardUpTo, cursor);
    const one: Ride = { serial, text, after, pictures: sent.files, drafts: sent };
    rides = [...rides, one];
    paint();
    return one;
  }

  /** They did not go, or nothing says which turn is theirs: they are on their way no longer. */
  function unride(one: Ride | undefined) {
    if (!one || !rides.includes(one)) return;
    rides = rides.filter((other) => other !== one);
    if (!signal.aborted) paint();
    wantTold();
  }

  /** Draws again shortly, once what is being heard has been heard. */
  function drawSoon() {
    redraw ??= setTimeout(repaint, streamPaintMs);
  }

  /** Whatever the engine told of and is not at hand is looked for, all of it at once. */
  function wantTold() {
    // While an answer to a send is awaited, a picture it may name is not asked for: it is at hand.
    if (rides.some((one) => one.named === undefined)) return;
    pictures.want([...told.values()].flat());
  }

  /**
   * Every turn that starts is heard here, in the order the engine started them, also one the
   * history told of before the stream came to it. Words on their way have arrived when the first
   * turn after their send starts with exactly the pictures the engine named for that send; the
   * oldest send first, and each turn for one send only. Their words are never asked.
   */
  function hear(event: { readonly id: number; readonly type: string; readonly payload: object }) {
    heardUpTo = Math.max(heardUpTo, event.id);
    if (event.type !== "turn.started" || !rides.length) return;
    const named = referencesIn(imagesOf(event.payload));
    if (!named.length) return;
    starts = [...starts, { id: event.id, pictures: namesOf(named) }];
    land();
  }

  function land() {
    const before = rides.length;
    const open: (typeof starts)[number][] = [];
    for (const start of starts) {
      const theirs = (one: Ride) =>
        start.id > one.after && one.named && namesOf(one.named) === start.pictures;
      const landed = rides.find(theirs);
      if (landed) rides = rides.filter((one) => one !== landed);
      // It may be the turn of a send whose answer is not in yet: the answer will say.
      else if (rides.some((one) => one.named === undefined && start.id > one.after))
        open.push(start);
    }
    starts = rides.length ? open : [];
    if (rides.length !== before) drawSoon();
  }

  /**
   * The engine named the pictures of words he sent from here. Each draft is kept under its name,
   * the words point at the kept files, and only then do the drafts go: no picture of his is ever
   * without a file behind it.
   */
  async function handOver(one: Ride, named: readonly ImageReference[]) {
    const sent = one.drafts;
    if (!sent) return;
    if (!kept.keeps) {
      // A reader that keeps no pictures has nothing to hand them to: his words name them only.
      one.drafts = undefined;
      one.pictures = one.pictures.map(() => nowhere);
      repaint();
      return sent.clear();
    }
    if (!areThese(sent.files, named)) return;
    one.drafts = undefined;
    const adopting = sent.files.flatMap((draft, at) => {
      const name = named[at];
      return name ? [pictures.adopt(name, draft)] : [];
    });
    const now = await Promise.all(adopting);
    one.pictures = one.pictures.map((draft, at) => now[at] ?? draft);
    repaint();
    await sent.clear(sent.files.flatMap(({ path }, at) => (now[at] ? [path] : [])));
  }

  function paint() {
    clearTimeout(redraw);
    redraw = undefined;
    if (signal.aborted) return;
    const asked = waits();
    const lastEnding = state.entries.findLastIndex(stopsTheWork);
    const steps = runsOf(state).map(({ run, isOver: ended }, _, all) => {
      // As in the conversation: with a request waiting, the turn at hand is not over.
      const at = state.entries.findIndex((entry) => entry.kind === "tool" && entry.run === run);
      const isOver = ended && !(asked.size > 0 && at > lastEnding && all.length > 0);
      const deed = deedOf(run, durations.get(run.callId), isOver, asked.has(run.callId));
      return [run.callId, deed] as const;
    });
    // Each step has its place in the log before the conversation's lines point at it.
    log.settle(steps.map(([id]) => id));
    const frame = chatFrame(turn, ready, name, lines(), log.place);
    if (frame !== painted) emit(frame);
    painted = frame;
    count(lines);
    log.publish(steps);
    facts({ running: state.turn !== undefined, model, effort, mode });
  }

  function dispose() {
    ready = false;
    hearing?.write(contact.key, false);
    controller.abort();
    count(() => []);
    clearTimeout(redraw);
    clearTimeout(deadline);
    asks.dispose();
  }

  function unavailable() {
    if (signal.aborted) return;
    leave();
    emit(chatFrame(turn, false, name, [{ role: "notice", text: "Conversation unavailable." }]));
    // Try again stands under the conversation; the window draws it as a button.
    emit(["notice", turn, "", "retry"].join("\t"));
  }

  /** The way to the engine broke. What was said stays on show while it is looked for again. */
  function dropped() {
    if (signal.aborted) return;
    if (!gone) return unavailable();
    leave();
    emit(chatFrame(turn, false, name, lines()));
    gone();
  }

  function leave() {
    dispose();
    facts({ running: false, model, effort, mode });
    // Whether words on their way arrived shows once the conversation is back; until then they
    // are his draft again, so they stand in the conversation no longer.
    rides = [];
    starts = [];
    if (pending !== undefined) sent(pending, false, uncertain);
  }

  /** A creature may be given another conversation of its own; every other job stays what it is. */
  async function matches() {
    if (contact.conversation !== id) return true;
    const detail = await client.creature(slug);
    return !isServedRefusal(detail) && detail.slug === slug && detail.conversation === id;
  }

  async function answer(seq: number, place: number, note?: string) {
    if (!ready) return;
    try {
      if (!(await matches())) return unavailable();
      if (ready) {
        hearing?.answered(contact.key);
        await asks.answer(seq, place, note);
      }
    } catch {
      dropped();
    }
  }

  async function reread() {
    const detail = await client.session(id).catch(() => undefined);
    if (signal.aborted || detail?.id !== id) return;
    if (unheard && workingSince() === undefined) read(detail);
    learn(detail);
    paint();
    if (ready) void asks.refresh();
  }

  function learn(detail: SessionDetail) {
    model = detail.model;
    effort = detail.effort;
    mode = detail.mode;
  }

  function read(detail: SessionDetail) {
    state = telling(detail);
    // A step heard live keeps the moment it began through a history that does not say it.
    const entries = state.entries.map((entry) => {
      const since = entry.kind === "tool" ? startedAt.get(entry.run.callId) : undefined;
      return entry.kind === "tool" && entry.run.startedAt === undefined && since !== undefined
        ? { ...entry, run: { ...entry.run, startedAt: since } }
        : entry;
    });
    state = { ...state, entries };
    cursor = Math.max(cursor, detail.asOf);
    unheard = false;
    told = picturesTold(detail, state.entries, telling);
    // An engine that says what waits is believed at every read, over anything remembered. Only
    // an event newer than the read knows better.
    if (detail.queued !== undefined && (unsure || detail.asOf >= queueAt))
      nowWaits(detail.queued, detail.asOf);
    if (arriving) {
      const { text, queued, drafts: sent, named } = arriving;
      arriving = undefined;
      // The engine's answer to his words named their pictures. A project's answer names none:
      // there the job was begun with his words, so its first words are his, and theirs are his.
      const first = detail.messages.find(({ role }) => role === "user");
      const theirs = named.length ? named : referencesIn(first?.parts);
      const after = Math.max(heardUpTo, cursor);
      const one: Ride = { serial: 0, text, after, pictures: sent.files, drafts: sent };
      if (areThese(sent.files, theirs)) one.named = theirs;
      // Words that wait their turn are on their way; words whose turn began are in the history,
      // and theirs may have begun since the answer: then the history's last words are they.
      const last = detail.messages.findLast(({ role }) => role === "user");
      const begun = namesOf(referencesIn(last?.parts)) === namesOf(theirs);
      if (queued && one.named && !begun) rides = [...rides, one];
      void handOver(one, theirs);
    }
    wantTold();
  }

  /** The work at hand began before he opened it, so its beginning is not told again. */
  function joinWork() {
    const since = workingSince();
    if (state.turn || since === undefined) return;
    unheard = true;
    state = { ...state, turn: { startedAt: new Date(since).toISOString(), userText: "" } };
  }

  async function readChanges() {
    const read = await client.changes?.(id).catch(() => undefined);
    if (signal.aborted || !read || typeof read === "string" || !Array.isArray(read.files)) return;
    files = read.files;
    if (!previewed) showChanges();
  }

  function showChanges() {
    const asked = previewed && {
      path: previewed.path,
      ...countsOf(previewRows()),
      note: "waits for you",
    };
    emit(changesFrame(turn, ++changesRevision, asked ? [asked] : files, asked !== undefined));
  }

  async function change(index: number) {
    if (previewed) {
      if (index === 0) emit(changeFrame(turn, changesRevision, index, previewRows()));
      return;
    }
    const file = files[index];
    const revision = changesRevision;
    if (!file || !client.changedFile) return;
    const read = await client.changedFile(id, file.path).catch(() => undefined);
    if (signal.aborted || revision !== changesRevision) return;
    const rows =
      read === undefined || typeof read === "string"
        ? [{ kind: "!" as const, old: 0, new: 0, text: "This file could not be read." }]
        : hunkRows(read);
    hunks = { revision, index, rows };
    emit(changeFrame(turn, revision, index, rows));
  }

  /** The file at that place of the list he was shown, and where its first changed line is. */
  function changed(revision: number, index: number): Changed | undefined {
    if (revision !== changesRevision) return undefined;
    if (previewed)
      return index === 0
        ? { path: previewed.path, line: firstChanged(previewRows()), waits: true }
        : undefined;
    const file = files[index];
    if (!file) return undefined;
    // Its lines are at hand where they are the ones the panel shows; else it opens at its top.
    const read = hunks?.revision === revision && hunks.index === index ? hunks.rows : [];
    return { path: file.path, line: firstChanged(read), waits: false };
  }

  async function listen() {
    let promptKey: string | number | undefined;
    let awaitingOutcome = false;

    async function reconcile(reason: "join" | "tree" | "end" | "outcome") {
      const detail = await client.session(id);
      if (signal.aborted) return;
      if (
        !detail ||
        detail.id !== id ||
        detail.endedAt ||
        !Number.isSafeInteger(detail.asOf) ||
        detail.asOf < cursor
      )
        throw new Error("Missing or outdated conversation");
      const joining = reason === "join";
      if (joining) promptKey = lastPromptIndex(detail);
      const ending = savedEnding(detail, promptKey ?? lastPromptIndex(detail));
      if (reason === "outcome" && (!ending || ending === "completed")) return;
      if (ending) awaitingOutcome = false;
      else if (joining && detail.outcomes && promptKey !== -1) awaitingOutcome = true;
      const [running, joined] = [reason === "tree" && !ending ? state.turn : undefined, unheard];
      read(detail);
      if (running && !state.turn) {
        state = { ...state, turn: running };
        unheard = joined;
      }
      learn(detail);
      if (joining && !ending) joinWork();
      // What follows is for an engine that does not say what waits, and so for what the desk
      // remembered alone. A server that started again counts its events anew, and holds nothing
      // that waited.
      if (unsure && queueAt > detail.asOf) nowWaits([], 0);
      doubt();
      // The history may be ahead of the stream. While words of his are on their way or wait, a
      // turn it tells of may be theirs, and the stream is about to say so: the drawing waits for
      // that, so that they never stand twice.
      const told = rides.length > 0 || queue.length > 0;
      if (!joining && told && detail.asOf > heardUpTo) drawSoon();
      else paint();
      void readChanges();
    }

    await reconcile("join");
    if (signal.aborted) return;
    let recovery: Promise<void> | undefined;
    deadline = setTimeout(dropped, 8000);
    const stream = client.events({
      session: id,
      since: cursor,
      signal,
      onOpen() {
        if (signal.aborted) return;
        clearTimeout(deadline);
        ready = true;
        paint();
        void asks.refresh();
      },
      onNotice(event) {
        if (event.kind !== "gap" || signal.aborted) return;
        // Events were lost, and with them perhaps the start of a turn of his: nothing says any
        // more which turn belongs to words on their way, so they wait for the engine's telling.
        rides = [];
        starts = [];
        void asks.refresh();
        recovery = (recovery ?? Promise.resolve()).then(() => reconcile("join")).catch(dropped);
      },
      pause: async () => dropped(),
    });
    for await (const event of stream) {
      if (recovery) {
        await recovery;
        recovery = undefined;
      }
      if (signal.aborted) return;
      if (event.type === "session.removed" && event.payload.sessionId === id) break;
      if (
        event.type === "creature.changed" &&
        event.payload.slug === slug &&
        (event.payload.change === "removed" ||
          (event.payload.change === "conversation" && contact.conversation === id))
      )
        break;
      if (event.sessionId !== id) continue;
      hear(event);
      if (event.type === "turn.started") promptKey = event.payload.entryId;
      const recorded = typeof promptKey === "string" && Object.hasOwn(state.outcomes, promptKey);
      if (event.type === "engine.error" || event.type === "turn.interrupted")
        awaitingOutcome = !recorded;
      if (event.type === "turn.started" || event.type === "turn.completed") awaitingOutcome = false;
      // The history says nothing of what waits, so this is heard whatever the history has told
      // since. It is drawn with what follows it: a message taken up leaves the list and starts
      // its turn in one breath, and stands once throughout.
      if (event.type === "queue.changed" && event.id >= queueAt) {
        nowWaits(event.payload.queued, event.id);
        drawSoon();
      }
      if (event.id <= cursor) {
        if (recorded) continue;
        const before = state;
        state = projectInFlight(state, event);
        if (state !== before) drawSoon();
        continue;
      }
      cursor = event.id;
      heard?.({ key: contact.key, plan: model && candidateOf(model)?.provider }, event);
      const step = event.type === "tool.started" || event.type === "tool.finished";
      if (step) {
        state = project(state, event);
        for (const { run } of runsOf(state)) {
          if (run.durationMs !== undefined) durations.set(run.callId, run.durationMs);
          if (run.startedAt !== undefined) startedAt.set(run.callId, run.startedAt);
        }
      }
      // A new turn takes the place of a request that waited through a restart.
      const mayAsk = ["gate.ask", "gate.permission", "turn.started", "engine.error"].includes(
        event.type,
      );
      if (mayAsk) void asks.refresh();
      if (event.type === "session.state" && awaitingOutcome) {
        await reconcile("outcome");
        continue;
      }
      const refreshTree =
        event.type === "session.tree" &&
        (event.payload.reason === "leaf" || state.streaming === undefined);
      if (closesTurn(event) || refreshTree) {
        await reconcile(refreshTree ? "tree" : "end");
        if (
          !signal.aborted &&
          event.type === "turn.completed" &&
          hasReplyText(event.payload.message)
        )
          emit(["replied", turn].join("\t"));
        void asks.refresh();
        continue;
      }
      if (!step) {
        if (event.type !== "turn.started" && event.type !== "turn.delta") continue;
        if (event.type === "turn.delta" && event.payload.delta.type !== "text") continue;
        const before = state.entries.at(-1);
        state = project(state, event);
        // A turn that starts names the pictures of the words it starts with.
        const said = state.entries.at(-1);
        const named = event.type === "turn.started" ? referencesIn(imagesOf(event.payload)) : [];
        if (named.length && said !== before && said?.kind === "user") {
          told = new Map(told).set(said, named);
          wantTold();
        }
      }
      drawSoon();
    }
    unavailable();
  }

  async function submit(
    serial: number,
    text: string,
    paths: readonly (string | undefined)[],
    way: Way,
  ) {
    const picked = { model, mode, effort, revision: pickRevision() };
    pending = serial;
    let submitted = false;
    let riding: Ride | undefined;
    const refuse = (words: string) => {
      unride(riding);
      sent(serial, false, words);
    };
    try {
      // A picture that fails its check sends nothing, and its file stays where the window put it.
      const read = paths.length ? await drafts.read(paths) : undefined;
      if (signal.aborted) return;
      if (typeof read === "string") return refuse(read);
      const { promptWith } = client;
      if (read?.images.length && !promptWith) return refuse(pictureRefusals.nowhere);
      // From here his words stand in the conversation with their pictures, at the drafts.
      if (read?.images.length) riding = ride(serial, text, read);
      const same = await matches();
      if (signal.aborted) return;
      if (!same) {
        refuse("Conversation changed. Nothing sent.");
        pending = undefined;
        unavailable();
        return;
      }
      if (
        picked.model !== model ||
        picked.mode !== mode ||
        picked.effort !== effort ||
        picked.revision !== pickRevision()
      )
        return refuse(changedDestination);
      const blocked = beforeSend?.(model);
      if (blocked) return refuse(blocked);
      submitted = true;
      // Words go into the work only where an agent program takes them itself: the engine would
      // cut the step in flight of a job it works. And while it waits for his answer nothing goes
      // into the work: what he writes then goes to it once he has answered, as the window says.
      const went: Way = way === "now" && program(model) && !asks.asks() ? "now" : "later";
      const behavior = behaviorOf[went];
      const { outcome, images: named } =
        read?.images.length && promptWith
          ? await promptWith(id, text, read.images, behavior)
          : { outcome: await client.prompt(id, text, behavior), images: [] };
      if (signal.aborted) return;
      if (outcome === "missing") {
        refuse("Conversation no longer exists. Nothing sent.");
        pending = undefined;
        unavailable();
        return;
      }
      // The engine has them. Had it refused, the drafts would stay for him to try again.
      if (riding && read) {
        // Its answer to this send names this send's pictures, in the order they were sent.
        if (areThese(read.files, named)) riding.named = named;
        // Their turn may have started already. That is settled before anything is drawn again,
        // so his words never stand twice.
        if (riding.named) land();
        await handOver(riding, named);
        // An answer that does not name them leaves nothing to know their turn by: his words
        // stand again when the engine tells of them itself, and are not guessed at meanwhile.
        if (!riding.named) unride(riding);
        wantTold();
      }
      if (signal.aborted) return;
      // A job at rest starts on his words at once, whichever way they were sent: nothing to say.
      sent(serial, true, outcome === "queued" ? sentWords(went, name) : "");
    } catch (error) {
      if (signal.aborted) return;
      if (!submitted) refuse("Could not verify this conversation. Nothing sent.");
      else if (error instanceof PromptRefusal) refuse("Stead declined this message. Draft kept.");
      else refuse((riding && whyNoPictures(error)) ?? uncertain);
    } finally {
      pending = undefined;
    }
  }

  function send(
    serial: number,
    text: string | undefined,
    paths: readonly (string | undefined)[] = [],
    way: Way = "later",
  ) {
    if (serial <= last) return;
    last = serial;
    if (!ready || pending !== undefined || text === undefined || (!text && !paths.length)) {
      sent(serial, false, "Not sent. Check the conversation and draft.");
      return;
    }
    const blocked = beforeSend?.(model);
    if (blocked) return sent(serial, false, blocked);
    hearing?.sent(contact.key);
    void submit(serial, text, paths, way);
  }

  /**
   * Takes back words that wait. The window names them by the number they were shown with, and the
   * reader alone knows which of the engine's it is. The window hears whether they were taken
   * back, why not when they were not, and where the pictures that went with them are.
   */
  async function back(number: number) {
    const said = (ok: boolean, words: string, files: readonly string[] = []) =>
      emit(backFrame(turn, number, ok, words, files));
    if (!ready || taking !== undefined) return said(false, notTakenBack.unsure);
    const item = queue.find(({ id: one }) => numbers.get(one) === number);
    const { cancelQueued } = client;
    if (item?.behavior !== "queue" || !isHis(item) || !cancelQueued)
      return said(false, notTakenBack.gone);
    taking = number;
    try {
      const shown = standing().waiting.find((one) => one.number === number)?.pictures ?? [];
      const same = await matches();
      if (signal.aborted) return;
      if (!same) return unavailable();
      const outcome = await cancelQueued(id, item.id);
      if (signal.aborted) return;
      if (outcome === "missing") return unavailable();
      if (outcome === "unknown-item") return said(false, notTakenBack.gone);
      // Its answer is the list without them. Pictures that were on their way with them are not
      // on their way any more; their files stay, for the window to attach again.
      const named = namesOf(referencesIn(imagesOf(item)));
      const ride = named
        ? rides.find((one) => one.named && namesOf(one.named) === named)
        : undefined;
      rides = rides.filter((one) => one !== ride);
      nowWaits(outcome.queued);
      paint();
      said(
        true,
        "",
        shown.map(({ path }) => path),
      );
    } catch {
      if (!signal.aborted) said(false, notTakenBack.unsure);
    } finally {
      taking = undefined;
    }
  }

  async function stop() {
    // Helpers it sent off may still be out when its own reply is over, and this stops them too.
    if (!ready || !client.abort) return;
    const outcome = await client.abort(id).catch(() => undefined);
    if (signal.aborted || outcome === "aborted" || outcome === "idle") return;
    emit(["notice", turn, "Could not stop the work. It goes on."].join("\t"));
  }

  void listen().catch(dropped);

  return {
    send,
    back: (number) => void back(number),
    waits({ queued, at }) {
      // Its own stream says the same, sooner or later: only what is newer than all it has heard
      // is taken from another, so a stream that lags never undoes what this one knows.
      if (signal.aborted || at <= queueAt) return;
      nowWaits(queued, at);
      drawSoon();
    },
    answer: (seq, place, note) => void answer(seq, place, note),
    reply(serial, picks, own) {
      if (ready) asks.reply(serial, picks, own);
    },
    write(on) {
      if (ready) hearing?.write(contact.key, on);
    },
    stop: () => void stop(),
    change: (index) => void change(index),
    changed,
    run: log.open,
    reread: () => void reread(),
    dispose,
  };
}

function lastPromptIndex(detail: SessionDetail) {
  return detail.messages.findLastIndex(({ role }) => role === "user");
}

function savedEnding(detail: SessionDetail, key: string | number) {
  return detail.outcomes?.find(({ index, entryId }) => index === key || entryId === key)?.outcome;
}

function projectInFlight(state: SessionProjection, event: BusEnvelope): SessionProjection {
  if (event.type === "turn.started")
    return { ...state, turn: { startedAt: event.ts, userText: event.payload.userText } };
  if (!state.turn) return state;
  if (closesTurn(event)) return { ...state, turn: undefined };
  if (event.type !== "turn.delta" || event.payload.delta.type !== "text") return state;
  if (state.streaming === undefined && state.entries.at(-1)?.kind !== "user") return state;
  return project(state, event);
}

/**
 * Whether an entry is where work stopped. A turn that only made way for words sent into the work
 * stopped nothing: the program went on, and the steps before it are part of the work at hand.
 */
function stopsTheWork(entry: SessionProjection["entries"][number]) {
  return entry.kind === "ending" && !entry.madeWay;
}

/** Every step, and whether the turn it belongs to is over: all but those of the running one are. */
function runsOf({ entries, turn }: SessionProjection) {
  const lastEnding = entries.findLastIndex(stopsTheWork);
  return entries.flatMap((entry, at) =>
    entry.kind === "tool" ? [{ run: entry.run, isOver: !turn || at < lastEnding }] : [],
  );
}

/**
 * A conversation on a server that has yet to answer, and that is looked for again when it goes
 * away. If it does not answer, this says so in its place.
 */
export function talkOnceReached(
  reach: () => Promise<TalkClient>,
  name: string,
  turn: number,
  emit: Emit,
  begin: (client: TalkClient, gone: () => void) => Talk,
  why: (error: unknown) => string,
): Talk {
  const looks = looksAgain();
  let talk: Talk | undefined;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let left = false;
  let opened = false;

  async function open() {
    try {
      const client = await reach();
      if (left) return;
      talk = begin(client, gone);
      opened = true;
      looks.found();
    } catch (error) {
      if (left) return;
      if (opened) lookAgain(error);
      else giveUp(error);
    }
  }

  function gone() {
    talk = undefined;
    lookAgain(undefined);
  }

  function lookAgain(error: unknown) {
    const wait = left ? undefined : looks.wait();
    if (wait !== undefined) waiting = setTimeout(() => void open(), wait);
    else giveUp(error);
  }

  function giveUp(error: unknown) {
    if (left) return;
    emit(chatFrame(turn, false, name, [{ role: "notice", text: why(error) }]));
    emit(["notice", turn, "", "retry"].join("\t"));
  }

  void open();
  return {
    send(serial, text, pictures, way) {
      const words = opened
        ? "Not sent. Stead's engine is starting again."
        : "Not sent. This project has not opened.";
      if (talk) talk.send(serial, text, pictures, way);
      else emit(["sent", turn, serial, 0, words].join("\t"));
    },
    back: (number) => talk?.back?.(number),
    waits: (held) => talk?.waits?.(held),
    answer: (serial, place, note) => talk?.answer(serial, place, note),
    reply: (serial, picks, own) => talk?.reply(serial, picks, own),
    write: (on) => talk?.write(on),
    stop: () => talk?.stop(),
    change: (index) => talk?.change(index),
    changed: (revision, index) => talk?.changed?.(revision, index),
    run: (index) => talk?.run(index),
    reread: () => talk?.reread?.(),
    dispose() {
      left = true;
      clearTimeout(waiting);
      talk?.dispose();
    },
  };
}

export interface Reading {
  readonly now?: number;
  readonly model?: string | undefined;
  readonly durations?: ReadonlyMap<string, number>;
  /** His words on their way with pictures, which the engine has yet to tell of. */
  readonly rides?: readonly Pick<Ride, "text" | "pictures">[];
  /** Where the pictures of words the engine told of are, in their order. */
  readonly shown?: (entry: UserEntry) => readonly Shown[];
  /** The calls a request waits for: their steps have not begun, whatever the engine tells. */
  readonly waits?: ReadonlySet<string>;
  /** His words the engine holds, in the order it will take them up. */
  readonly waiting?: readonly Waiting[];
}

/**
 * Which steps wait for his answer. A request and its step are one tool call and share its id,
 * so each request's step is the unfinished one with its call's id. Where a request of this
 * conversation names a call no step has (the engine told of the two apart), the newest
 * unfinished step of the same tool waits, and failing that the newest unfinished one: nothing
 * of this conversation runs while it asks. A helper's request has its step in the helper's own
 * conversation and marks none here.
 */
export function waitingSteps(
  runs: readonly Pick<ToolRun, "callId" | "name" | "phase">[],
  asks: readonly { readonly callId: string; readonly tool: string; readonly own: boolean }[],
): ReadonlySet<string> {
  const open = runs.filter(({ phase }) => ["running", "proposed", "asking"].includes(phase));
  const waits = new Set<string>();
  for (const ask of asks) {
    const free = open.filter(({ callId }) => !waits.has(callId));
    const step =
      open.find(({ callId }) => callId === ask.callId) ??
      (ask.own ? (free.findLast(({ name }) => name === ask.tool) ?? free.at(-1)) : undefined);
    if (step) waits.add(step.callId);
  }
  return waits;
}

export function transcript(
  state: SessionProjection,
  speaker: string,
  { now = Date.now(), model, durations, rides = [], shown, waits, waiting = [] }: Reading = {},
): ChatLine[] {
  const parts: (ChatLine | Deed)[] = [];
  // A conversation opened after its turn began has not heard the turn start. While a request
  // of it waits, that turn is under way all the same, and none of its steps is over.
  let isOver = state.turn === undefined && !waits?.size;
  const by: Pick<ChatLine, "tail"> = model ? { tail: [["q", model]] } : {};
  for (let i = state.entries.length - 1; i >= 0 && parts.length < 1024; i--) {
    const entry = state.entries[i];
    if (!entry) continue;
    if (entry.kind === "user") parts.push(spoken(entry, shown?.(entry)));
    else if (entry.kind === "assistant") parts.push({ role: "assistant", text: entry.text, ...by });
    else if (entry.kind === "notice" && entry.emptyReply)
      parts.push({ role: "status", text: "The model finished without a text reply." });
    else if (entry.kind === "tool") {
      const { callId } = entry.run;
      parts.push(deedOf(entry.run, durations?.get(callId), isOver, waits?.has(callId)));
    } else if (entry.kind === "ending") {
      // A turn that only made way for words sent into the work draws no line: nothing stopped.
      if (entry.madeWay) continue;
      isOver = true;
      parts.push({
        role: entry.outcome === "failed" ? "failure" : "status",
        text: endingWords(entry),
      });
    }
  }
  const lines = chatLines(parts.reverse(), now);
  if (state.turn && state.streaming === undefined && lines.at(-1)?.role !== "doing") {
    const since = Date.parse(state.turn.startedAt);
    lines.push({
      role: "doing",
      text: "Working",
      tail: Number.isFinite(since) ? [["q", secondsWords(now - since)]] : [],
    });
  }
  // His words on their way stand at the foot, above only the line that counts the seconds.
  for (const { text, pictures } of rides) {
    const at = lines.at(-1)?.role === "doing" ? lines.length - 1 : lines.length;
    lines.splice(at, 0, withPictures(text, pictures));
  }
  // What the engine holds of his stands under everything, the line that counts the seconds too:
  // first what is done, then what is being done, then what waits behind it.
  lines.push(...waiting.map(waitingLine));
  if (!lines.length) lines.push({ role: "notice", text: `Start a conversation with ${speaker}.` });
  return recent(lines, speaker);
}

/** Words of his that wait: beside his name what becomes of them, and how many pictures they have. */
export function waitingLine({ text, pictures, way, number }: Waiting): ChatLine {
  const tail: Span[] = [["q", waitingWords[way]]];
  if (pictures.length) tail.push(["q", pictureWords(pictures.length)]);
  return {
    role: "waiting",
    text,
    tail,
    ...(pictures.length ? { pictures } : {}),
    ...(number === undefined ? {} : { waits: number }),
  };
}

/** What the window hears of a message it asked to have taken back. */
export function backFrame(
  turn: number,
  number: number,
  ok: boolean,
  words: string,
  files: readonly string[] = [],
) {
  // Only pictures whose files are at hand are named: the window attaches those again.
  const paths = files.filter(Boolean).map((file) => clean(file));
  return ["back", turn, number, ok ? 1 : 0, clean(words), files.length, ...paths].join("\t");
}

/**
 * Whether words are his own to see waiting and to take back: typed here or sent by another window
 * of his. What a creature's thread, the engine or an agent program put there is none of his.
 */
function isHis({ origin }: Pick<QueuedPrompt, "origin">) {
  return origin === undefined || origin.kind === "keeper" || origin.kind === "external";
}

/** How work ended before it was done, in plain words; a failure the engine explained in its own. */
export const endings = {
  stopped: "Stopped before it was done.",
  shutdown: "Stopped before it was done: Stead's engine went away.",
  failed: "It could not finish this.",
} as const;

/**
 * The engine's own words for an ending are never his to read: each is said plainly. Only what it
 * recorded of a failure, which is the failure's own reason, stands as it came.
 */
function endingWords({ text }: EndingEntry) {
  switch (text) {
    case endingLines.shutdown:
      return endings.shutdown;
    case endingLines.interrupted:
      return endings.stopped;
    case endingLines.failed:
      return endings.failed;
    default:
      return clean(text.slice(-30000));
  }
}

/** His own words, or a quiet line for a turn that nobody typed. */
function spoken(entry: UserEntry, pictures: readonly Shown[] = []): ChatLine {
  const { text, origin } = entry;
  switch (origin?.kind) {
    case "program":
      return { role: "status", text };
    case "answer":
      return { role: "status", text: answerLine(origin) };
    case "reach":
      return { role: "status", text: reachLine(origin) };
    default:
      return pictures.length ? withPictures(text, pictures) : { role: "user", text };
  }
}

/** Words of his that pictures went with: how many stands beside his name, and where each is. */
function withPictures(text: string, pictures: readonly Shown[]): ChatLine {
  return { role: "user", text, tail: [["q", pictureWords(pictures.length)]], pictures };
}

/**
 * The pictures that went with an earlier message of his, as the engine tells it: by name, kind and
 * size, never by their bytes. `told` holds what its history and its events said, by the words they
 * came with.
 */
export function picturesOf(entry: UserEntry, told: Told): readonly ImageReference[] {
  return told.get(entry) ?? [];
}

/** The conversation as its history tells it: the last of it, which is what the window shows. */
export function telling(detail: SessionDetail) {
  return projectAll(replayBase(detail), historyEnvelopes(detail).slice(-240));
}

/** What stands for a message's words when the history is told to learn which line is which message. */
const placeMark = "\u0000stead-place:";

/**
 * Which words of the conversation pictures went with, by the engine's history. A message is known
 * by its place in that history and by nothing else. The history is told a second time with each
 * message's words replaced by its place; since nothing but the words differs, the two tellings
 * come out line for line alike, and the second says which message each line of the first is. If
 * they ever did not, no line is given any picture: none is better than a wrong one.
 */
export function picturesTold(
  detail: SessionDetail,
  entries: SessionProjection["entries"],
  tell: (history: SessionDetail) => Pick<SessionProjection, "entries"> = telling,
): Told {
  const told = new Map<UserEntry, readonly ImageReference[]>();
  const { messages } = detail;
  if (!messages.some(({ role, parts }) => role === "user" && referencesIn(parts).length))
    return told;
  const placed = messages.map((message, at) =>
    message.role === "user"
      ? { role: message.role, parts: [{ type: "text" as const, text: `${placeMark}${at}` }] }
      : message,
  );
  const places = tell({ ...detail, messages: placed }).entries;
  if (places.length !== entries.length) return told;
  for (const [line, entry] of entries.entries()) {
    const place = places[line];
    if (entry.kind !== place?.kind) return new Map();
    if (entry.kind !== "user" || place.kind !== "user") continue;
    if (!place.text.startsWith(placeMark)) continue;
    const message = messages[Number(place.text.slice(placeMark.length))];
    // The line says other words than the message at that place: the tellings are not alike.
    if (message?.role !== "user" || wordsOf(message) !== entry.text) return new Map();
    const named = referencesIn(message.parts);
    if (named.length) told.set(entry, named);
  }
  return told;
}

function wordsOf({ parts }: SessionDetail["messages"][number]) {
  return parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

/** The names of some pictures, in their order, as one word to compare them by. */
function namesOf(pictures: readonly ImageReference[]) {
  return pictures.map(({ id }) => id).join(" ");
}

/** What a turn that starts says of the pictures of its words; an engine may say nothing. */
function imagesOf(payload: object): unknown {
  return "images" in payload ? payload.images : undefined;
}

/** Whether these drafts are the pictures the engine named: as many, each of that kind and size. */
function areThese(drafts: readonly DraftFile[], named: readonly ImageReference[]) {
  return (
    drafts.length === named.length &&
    drafts.every((draft, at) => {
      const name = named[at];
      return draft.mediaType === name?.mediaType && draft.bytes === name.bytes;
    })
  );
}

/** What was said and what was done, in order: deeds next to each other fold where they may. */
export function chatLines(parts: readonly (ChatLine | Deed)[], now: number): ChatLine[] {
  const lines: ChatLine[] = [];
  let deeds: Deed[] = [];
  const close = () => {
    lines.push(...deedLines(deeds, now));
    deeds = [];
  };
  for (const part of parts) {
    if ("tool" in part) deeds.push(part);
    else {
      close();
      lines.push(part);
    }
  }
  close();
  return lines;
}

export function recent(lines: readonly ChatLine[], name: string) {
  const result: ChatLine[] = [];
  let remaining = 30000;
  for (let i = lines.length - 1; i >= 0 && result.length < 512; i--) {
    const line = lines[i];
    if (!line) break;
    const { role, text } = line;
    const his = role === "user" || role === "waiting";
    remaining -= 2 + (role === "assistant" ? name.length + 1 : his ? 4 : 0);
    if (remaining <= 0) break;
    let start = Math.max(0, text.length - remaining);
    if (start && /[\uDC00-\uDFFF]/.test(text.charAt(start))) start++;
    result.push({ ...line, text: display(text.slice(start)) });
    remaining -= text.length;
  }
  return result.reverse();
}

function display(value: string) {
  return value.slice(-30000).replace(/\r\n?/g, "\n").split("\n").map(clean).join("\n");
}

function positive(value: string | undefined): value is string {
  return value !== undefined && /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value));
}

/** His words on a line that carries pictures: hexadecimal digits, or `-` for none at all. */
export function wordsBeside(hex: string | undefined) {
  return hex === "-" ? "" : draft(hex);
}

export function draft(hex: string | undefined) {
  if (!hex || hex.length > 48000 || hex.length % 2 || /[^0-9a-f]/.test(hex)) return;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(hex, "hex"));
    if (text.trim() && text.length <= 8000 && !text.includes("\0")) return text;
  } catch {
    return;
  }
}
