import {
  type ConsoleClient,
  closesTurn,
  emptyProjection,
  endingLines,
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
  type EffortLevel,
  isServedRefusal,
  type SessionDetail,
  type ToolPreview,
} from "@keywork-app/protocol";
import { answerLine, reachLine } from "../../ui/src/page/origin.ts";
import { candidateOf } from "../../ui/src/shell/models.ts";
import { makeAsks } from "./asks.ts";
import { type ChangedRow, changeFrame, changesFrame, countsOf, hunkRows } from "./changes.ts";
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
    >
  > & {
    /**
     * Queues his words with the pictures that ride with them; the words may then be empty. The
     * answer names each picture the engine took, in the order they were sent.
     */
    promptWith?(id: string, text: string, images: readonly PromptImage[]): Promise<Prompted>;
  };

/** How a prompt with pictures was taken. */
export interface Prompted {
  readonly outcome: Awaited<ReturnType<ConsoleClient["prompt"]>>;
  readonly images: readonly ImageReference[];
}
export type Emit = (line: string) => void;
const streamPaintMs = 100;
const uncertain = "Delivery unconfirmed. Check the conversation before sending again.";

export type ChatLine = {
  role: "user" | "assistant" | "status" | "failure" | "notice" | "doing" | "did" | "slip";
  text: string;
  /** What stands beside the speaker's name, or after a deed's words. */
  tail?: readonly Span[];
  /** The pictures that went with words of his: where each file is, or no path while it is not. */
  pictures?: readonly Shown[];
  /** The step a line of work stands for in the log, as the log knows it. */
  step?: string | undefined;
};

/** What the town hears of the open conversation. */
export type Hearing = ReturnType<typeof createDoings>;

/** One open conversation, as the window's acts reach it. */
export interface Talk {
  /**
   * `pictures` are the files that ride with his words, as the window named them; one it named badly
   * comes as undefined. With pictures the words may be empty.
   */
  send(serial: number, text: string | undefined, pictures?: readonly (string | undefined)[]): void;
  /** Answers a request with the choice at that place in the list it was shown with. */
  answer(serial: number, place: number, note?: string): void;
  /** Answers a question: the choices he took, and his own words. */
  reply(serial: number, picks: readonly number[], own: string | undefined): void;
  write(on: boolean): void;
  stop(): void;
  change(index: number): void;
  run(index: number): void;
  /** A picker changed what it works with: read that again. */
  reread?(): void;
  dispose(): void;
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
    if (verb === "talk-send" && args.length > 2) {
      // After his words comes each picture that rides with them.
      selected.send(
        Number(id),
        wordsBeside(value),
        args.slice(2).map((file) => picturePath(file)),
      );
      return;
    }
    if (args.length !== 2) return;
    if (verb === "talk-send") selected.send(Number(id), draft(value));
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
  const fields = lines.flatMap(({ role, text, tail, step }) => [
    role,
    [tailField(tail), ...placed(step)].filter(Boolean).join("\x1e"),
    text.replaceAll("\n", "\x1f"),
  ]);
  const frame = ["chat", turn, ready ? 1 : 0, clean(name), lines.length, ...fields];
  return [...frame, ...picturesFields(lines)].join("\t");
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

/** Keeps the seconds of the line at the foot counting without sending the conversation again. */
export function counting(turn: number, emit: Emit) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let shown = "";
  return (lines: () => readonly ChatLine[]) => {
    clearInterval(timer);
    timer = undefined;
    const last = lines().at(-1);
    if (last?.role !== "doing" || !last.tail?.length) return;
    shown = tailField(last.tail);
    timer = setInterval(() => {
      const next = tailField(lines().at(-1)?.tail);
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
  // The engine times a step once, live; a replay of the history has lost it.
  const durations = new Map<string, number>();
  /** Which of his words pictures went with, as the engine's history and events told it. */
  let told: Told = new Map();
  /** His words on their way with pictures, until the engine tells of them itself. */
  let rides: readonly Ride[] = [];
  /** Turns that started with pictures after words of his were sent, and are nobody's yet. */
  let starts: readonly { readonly id: number; readonly pictures: string }[] = [];
  /** The last event heard on the conversation's stream, also one the history had told of already. */
  let heardUpTo = 0;
  let arriving = began;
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
    return transcript(state, name, {
      ...{ now, model: model && modelName(model), durations },
      ...{ rides, shown, waits: waits() },
    });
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
    const lastEnding = state.entries.findLastIndex(({ kind }) => kind === "ending");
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
    cursor = Math.max(cursor, detail.asOf);
    unheard = false;
    told = picturesTold(detail, state.entries, telling);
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
    emit(changeFrame(turn, revision, index, rows));
  }

  async function listen() {
    async function reconcile(joining: boolean) {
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
      read(detail);
      learn(detail);
      if (joining) joinWork();
      // The history may be ahead of the stream. While words of his are on their way, a turn it
      // tells of may be theirs, and the stream is about to say so: the drawing waits for that.
      if (!joining && rides.length && detail.asOf > heardUpTo) drawSoon();
      else paint();
      void readChanges();
    }

    await reconcile(true);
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
        recovery = (recovery ?? Promise.resolve()).then(() => reconcile(true)).catch(dropped);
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
      if (event.id <= cursor) continue;
      cursor = event.id;
      heard?.({ key: contact.key, plan: model && candidateOf(model)?.provider }, event);
      const step = event.type === "tool.started" || event.type === "tool.finished";
      if (step) {
        state = project(state, event);
        for (const { run } of runsOf(state))
          if (run.durationMs !== undefined) durations.set(run.callId, run.durationMs);
      }
      // A new turn takes the place of a request that waited through a restart.
      const mayAsk = ["gate.ask", "gate.permission", "turn.started"].includes(event.type);
      if (mayAsk) void asks.refresh();
      if (closesTurn(event) || event.type === "session.tree" || event.type === "engine.error") {
        await reconcile(false);
        if (
          !signal.aborted &&
          event.type === "turn.completed" &&
          event.payload.message.role === "assistant"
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

  async function submit(serial: number, text: string, paths: readonly (string | undefined)[]) {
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
      submitted = true;
      const { outcome, images: named } =
        read?.images.length && promptWith
          ? await promptWith(id, text, read.images)
          : { outcome: await client.prompt(id, text, "queue"), images: [] };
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
      sent(serial, true, outcome === "queued" ? "Queued after the current turn." : "");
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
  ) {
    if (serial <= last) return;
    last = serial;
    if (!ready || pending !== undefined || text === undefined || (!text && !paths.length)) {
      sent(serial, false, "Not sent. Check the conversation and draft.");
      return;
    }
    hearing?.sent(contact.key);
    void submit(serial, text, paths);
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
    answer: (seq, place, note) => void answer(seq, place, note),
    reply(serial, picks, own) {
      if (ready) asks.reply(serial, picks, own);
    },
    write(on) {
      if (ready) hearing?.write(contact.key, on);
    },
    stop: () => void stop(),
    change: (index) => void change(index),
    run: log.open,
    reread: () => void reread(),
    dispose,
  };
}

/** Every step, and whether the turn it belongs to is over: all but those of the running one are. */
function runsOf({ entries, turn }: SessionProjection) {
  const lastEnding = entries.findLastIndex(({ kind }) => kind === "ending");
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
    send(serial, text, pictures) {
      const words = opened
        ? "Not sent. Stead's engine is starting again."
        : "Not sent. This project has not opened.";
      if (talk) talk.send(serial, text, pictures);
      else emit(["sent", turn, serial, 0, words].join("\t"));
    },
    answer: (serial, place, note) => talk?.answer(serial, place, note),
    reply: (serial, picks, own) => talk?.reply(serial, picks, own),
    write: (on) => talk?.write(on),
    stop: () => talk?.stop(),
    change: (index) => talk?.change(index),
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
  { now = Date.now(), model, durations, rides = [], shown, waits }: Reading = {},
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
    else if (entry.kind === "tool") {
      const { callId } = entry.run;
      parts.push(deedOf(entry.run, durations?.get(callId), isOver, waits?.has(callId)));
    } else if (entry.kind === "ending") {
      isOver = true;
      parts.push({
        role: entry.outcome === "failed" ? "failure" : "status",
        text:
          entry.text === endingLines.shutdown
            ? "Stopped before it was done: Stead's engine went away."
            : clean(entry.text.slice(-30000)),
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
  if (!lines.length) lines.push({ role: "notice", text: `Start a conversation with ${speaker}.` });
  return recent(lines, speaker);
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
    remaining -= 2 + (role === "assistant" ? name.length + 1 : role === "user" ? 4 : 0);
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
