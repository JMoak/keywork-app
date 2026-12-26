// The offline sample as a desk: its jobs answer, ask, stop and deliver as real ones do, on made-up
// work. No message leaves the window and nothing runs.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FeedItem } from "@keywork-app/protocol";
import { feedOrder } from "../../ui/src/feed/order.ts";
import { askFrame, review } from "./asks.ts";
import { type ChangedRow, changeFrame, changesFrame, countsOf, hunkRows } from "./changes.ts";
import { type Deed, notAllowed, waitsForYou } from "./deeds.ts";
import { type Desk, folderChoice } from "./desk.ts";
import { ageWords, type Job, type JobState } from "./jobs.ts";
import { noProject } from "./kept.ts";
import { emptyMarket, sampleMarket } from "./market.ts";
import { type Editor, firstChanged, type Outside } from "./out.ts";
import type { Choice, Pick, Picker, Plan } from "./picks.ts";
import { type Drafts, noDrafts, type Pictures, pictureWords, type Shown } from "./pictures.ts";
import { type Kept, noKept, nowhere } from "./pictures-kept.ts";
import {
  modeChoices,
  modeOf,
  modePick,
  type Offer,
  sampleOffers,
  samplePrograms,
} from "./programs.ts";
import { projectChoices } from "./projects.ts";
import { askQuestions, questionFrame } from "./questions.ts";
import { awaySample, busyCast, firstSample, sampleCommand } from "./sample.ts";
import { type First, firstCast, playFirst } from "./sample-first.ts";
import { sampleMark, samplePath } from "./sample-pictures.ts";
import { sampleTree } from "./sample-tree.ts";
import {
  agents,
  busyAsks,
  busyJobs,
  efforts,
  type Part,
  quietJobs,
  type SampleAsk,
  type SampleJob,
  sampleReason,
  sundayQuestions,
} from "./sample-work.ts";
import {
  backFrame,
  type ChatLine,
  chatFrame,
  chatLines,
  counting,
  type Emit,
  type Hearing,
  notTakenBack,
  recent,
  sentWords,
  stepLog,
  type Talk,
  type TalkFacts,
  waitingLine,
} from "./talk.ts";
import { type Contact, sampleResidents, shortNames } from "./town.ts";

export interface Practice {
  readonly busy?: boolean;
  /** A creature comes with a question, and the open job asks before it runs a command. */
  readonly request?: boolean;
  /** One creature and no jobs: a new person's first window. */
  readonly empty?: boolean;
  /** The engine goes away once, a few seconds in, and is back after some looks. */
  readonly away?: boolean;
  /** The first minute, from one of its cards on. */
  readonly first?: First | undefined;
  /** Scales every wait, so a test need not sit through the creatures' work. */
  readonly pace?: number;
  /**
   * What the sample waits by: given how long, in the sample's own ms, and what happens then, it
   * gives back what calls that off. Without it the sample waits by the real clock, each wait
   * scaled by `pace`, which is what he sees. A test that has to find the sample at one step of
   * its work gives a clock of its own and lets the time pass by hand.
   */
  readonly clock?: SampleClock;
}

export type SampleClock = (ms: number, then: () => void) => () => void;

/**
 * The sample's stretch of work after a message, in ms: it reads, runs a check, writes its reply,
 * then delivers.
 */
export const stretch = {
  read: 700,
  check: 2_900,
  write: 5_300,
  /** The reply arrives four characters each step. */
  stream: 50,
  /** It sets off with its delivery this long after the reply has landed. */
  deliver: 1_500,
  /** The sample's asker sets off for the hall this long after the window opens. */
  question: 2_500,
  /** The open job asks this long after he opens it. */
  ask: 1_500,
} as const;

/** Past any card's own serial: whatever question stood is closed. */
const questionsEnd = 1_000_000;

interface Held {
  job: Job;
  readonly contact: Contact;
  readonly branch: string;
  parts: Part[];
  readonly files: SampleJob["files"];
  answer: string;
  /** What it waits for: its sheet to allow or deny, or questions to answer. */
  waits:
    | {
        kind: "ask";
        sheet: string;
        offers: readonly Offer[];
        reason?: string;
        /** The step that waits for the answer, and the change it would make to a file. */
        tool: string;
        subject: string;
        change?: SampleAsk["change"];
      }
    | { kind: "question" }
    | undefined;
  picks: Record<Exclude<Picker, "project" | "creature">, string>;
  /** The model it began on, which said whatever the sample has it say before he sends anything. */
  readonly first: string;
  item: FeedItem;
  delivery: string | null;
  /** The rest of its stretch of work, which goes on whether or not he looks. */
  readonly ahead: Set<() => void>;
  /**
   * Words he sent to wait while it worked, in their order: each is said, and answered, once it is
   * done with what it is at. Each has the number the window takes it back by.
   */
  queued: Queued[];
  /** Given from home and not taken up yet. */
  fresh?: boolean;
  /** The open conversation, when this job is the open one. */
  talk?: { paint(): void; landed(): void } | undefined;
}

interface Queued {
  readonly number: number;
  readonly text: string;
  readonly pictures: readonly Shown[];
}

const defaults = { agent: "opus", effort: "high", asks: "" } as const;

/** A sample's own picture is where the reader wrote it, once it has. */
function placed(pictures: readonly Shown[]): Shown[] {
  return pictures.map((one) =>
    one.path.startsWith(sampleMark)
      ? { ...one, path: samplePath(one.path.slice(sampleMark.length)) }
      : one,
  );
}

/** At which look the sample's engine is there again; undefined until it has gone away. */
let looksLeft: number | undefined;

export function sampleDesk(
  {
    busy,
    request,
    empty,
    away = awaySample,
    first: minute = firstSample,
    pace = 1,
    clock = realClock(pace),
  }: Practice = {},
  /** The pictures of his messages are read and checked as real ones are, and then go nowhere. */
  drafts: Drafts = noDrafts,
  /** They are kept as a real conversation's are, so his words show them; none from an earlier run. */
  kept: Kept = noKept,
  /**
   * A folder the sample may write its made-up projects in, so that a file or a folder of one can
   * leave the window as a real one does. Without it the sample's jobs have no folder.
   */
  workFolder?: string,
): Desk {
  void kept.sweep([]);
  if (away && looksLeft && --looksLeft) throw new Error("The sample's engine is away.");
  const now = Date.now();
  const newcomers = minute && firstCast(minute);
  let cast: readonly Contact[] =
    newcomers ?? (busy ? busyCast() : empty ? sampleResidents().slice(0, 1) : sampleResidents());
  let shorts = shortNames(cast.map(({ name }) => name));
  let works = minute !== "program";
  let place: { name: string; root: string } | undefined;
  const work = busy
    ? busyJobs(
        now,
        cast.map(({ name }) => name),
      )
    : empty || newcomers
      ? []
      : quietJobs(now);
  /** What calls off each wait that is still to come. */
  const ahead = new Set<() => void>();
  let changed: (roster?: boolean) => void = () => {};
  let hearing: Hearing | undefined;
  let made = 0;
  /** The numbers given to words that wait, across the sample's jobs. */
  let numbered = 0;
  let items: readonly FeedItem[] = [];
  const held = work.map(hold);
  const home: Record<Picker, string> = {
    project: work[0]?.project ?? (newcomers ? noProject : "My first project"),
    creature: cast[0]?.key ?? "",
    ...defaults,
  };
  const first = held[0];
  if (busy && first) wait(first, asked(first, sampleCommand));
  if (busy)
    for (const ask of busyAsks) {
      const one = held.find(({ job }) => job.id === ask.id);
      if (one) wait(one, askedFor(one, ask));
    }
  relist();

  function hold(sample: SampleJob): Held {
    const index = cast.findIndex(({ name }) => name === sample.creature);
    const contact = cast[index];
    if (!contact) throw new Error("A sample job belongs to nobody");
    const job: Job = {
      id: sample.id,
      title: sample.title,
      project: sample.project,
      creature: contact.key,
      name: contact.name,
      short: shorts[index] ?? contact.name,
      state: sample.state,
      at: sample.at,
    };
    return {
      job,
      contact,
      branch: sample.branch,
      parts: [...sample.parts],
      files: sample.files,
      answer: contact.example?.answer ?? "It is done.",
      waits: undefined,
      picks: { ...defaults, ...(sample.agent ? { agent: sample.agent } : {}) },
      first: sample.agent ?? defaults.agent,
      item: itemOf(job, null),
      delivery: null,
      ahead: new Set(),
      queued: (sample.waiting ?? []).map(({ text, pictures = [] }) => ({
        number: ++numbered,
        text,
        pictures,
      })),
    };
  }

  /** A request to run a command, with what the program behind its model offers for one. */
  function asked(one: Held, command: string, reason?: string): Held["waits"] {
    return {
      kind: "ask",
      ...(reason ? { reason } : {}),
      sheet: sheetOf(one, "bash", command, "Offline sample. No command will run."),
      offers: sampleOffers[groupOf(one.picks.agent)] ?? [],
      tool: "bash",
      subject: command,
    };
  }

  /** One of the busy day's other requests, with the answers it was given. */
  function askedFor(one: Held, ask: SampleAsk): Held["waits"] {
    const note =
      ask.tool === "bash"
        ? "Offline sample. No command will run."
        : "Offline sample. No file will change.";
    return {
      kind: "ask",
      ...(ask.reason ? { reason: ask.reason } : {}),
      sheet: sheetOf(one, ask.tool, ask.subject, note, ask.change),
      offers: ask.offers,
      tool: ask.tool,
      subject: ask.subject,
      ...(ask.change ? { change: ask.change } : {}),
    };
  }

  /** The job waits for his answer: its step stands in the conversation, not yet taken. */
  function wait(one: Held, waits: Held["waits"]) {
    one.waits = waits;
    if (waits?.kind === "ask")
      one.parts.push({
        tool: waits.tool,
        subject: waits.subject,
        state: "doing",
        note: waitsForYou,
      });
  }

  function relist() {
    items = feedOrder(held.map(({ item }) => item));
  }

  function stand(one: Held, state: JobState) {
    if (one.job.state === state && state !== "delivered") return;
    const at = Date.now();
    one.job = { ...one.job, state, at };
    // A delivery the creature carries to the hall in a crate, as the product's own walk does.
    one.delivery = state === "delivered" ? `${one.job.id}-${at}` : one.delivery;
    one.item = itemOf(one.job, one.delivery);
    relist();
    changed();
  }

  function later(ms: number, run: () => void) {
    const off = clock(ms, () => {
      ahead.delete(cancel);
      run();
    });
    const cancel = () => {
      off();
      ahead.delete(cancel);
    };
    ahead.add(cancel);
    return cancel;
  }

  /** The step at hand is over. */
  function settle(one: Held, how: Partial<Deed> = {}) {
    one.parts = one.parts.map((part) => {
      if (!("tool" in part) || part.state !== "doing") return part;
      const counts = one.files?.find(({ path }) => path === part.subject);
      const { since, ...rest } = part;
      return {
        ...rest,
        state: "did" as const,
        ms: since === undefined ? undefined : Date.now() - since,
        ...(part.tool === "edit" && counts ? countsOf(hunkRows(counts)) : {}),
        ...how,
      };
    });
  }

  function soon(one: Held, ms: number, run: () => void) {
    const cancel = later(ms, () => {
      one.ahead.delete(cancel);
      run();
    });
    one.ahead.add(cancel);
  }

  function idle(one: Held) {
    for (const cancel of one.ahead) cancel();
    one.ahead.clear();
    hearing?.tool(one.contact.key, undefined);
  }

  /** A step taken up. */
  function step(one: Held, tool: string, subject: string) {
    const since = Date.now();
    one.parts.push({ tool, subject, state: "doing", since });
    hearing?.tool(one.contact.key, { name: tool, subject, since });
    one.talk?.paint();
  }

  function play(one: Held, answer: string) {
    const { key } = one.contact;
    soon(one, stretch.read, () => {
      stand(one, "working");
      step(one, "read", "invitation.md");
    });
    soon(one, stretch.check, () => {
      settle(one, { output: ["Doors open at 6:30 pm.", "The talk starts at 7 pm."] });
      step(one, "bash", "bun test");
    });
    soon(one, stretch.write, () => {
      settle(one, { note: "12 passed", output: [" 12 pass", " 0 fail"] });
      hearing?.tool(key, undefined);
      const place = one.parts.length;
      const words = [...answer];
      let shown = 0;
      const stream = () => {
        shown = Math.min(words.length, shown + 4);
        const text = words.slice(0, shown).join("");
        one.parts[place] = { role: "assistant", text, tail: by(one.picks.agent) };
        one.talk?.paint();
        if (shown < words.length) return soon(one, stretch.stream, stream);
        hearing?.replied(key);
        one.talk?.landed();
        soon(one, stretch.deliver, () => {
          stand(one, "delivered");
          one.talk?.paint();
          takeNext(one);
        });
      };
      stream();
    });
  }

  /** What waited longest is said now, and answered in its turn. */
  function takeNext(one: Held) {
    const next = one.queued.shift();
    if (!next) return;
    const said = { role: "user" as const, text: next.text, at: Date.now() };
    one.parts.push(next.pictures.length ? { ...said, pictures: next.pictures } : said);
    hearing?.sent(one.contact.key);
    stand(one, "working");
    one.talk?.paint();
    play(one, one.answer);
  }

  function open(
    job: Job,
    turn: number,
    emit: Emit,
    heard: Hearing,
    facts: (facts: TalkFacts) => void,
  ): Talk {
    hearing = heard;
    const found = held.find((one) => one.job.id === job.id);
    if (!found) throw new Error("This sample job is not held");
    const one = found;
    const { contact } = one;
    const log = stepLog(turn, emit);
    const count = counting(turn, emit);
    let closed = false;
    let last = 0;
    let serial = 0;
    let shownAsk = "";
    let asking: ReturnType<typeof askQuestions> | undefined;
    function lines(at = Date.now()): ChatLine[] {
      let nth = 0;
      const said = one.parts.map((part): ChatLine | Deed => {
        // The log keeps the sample's steps by their order.
        if ("tool" in part) return { ...part, id: String(nth++) };
        const { at: when, ...said } = part;
        const line = said.pictures ? { ...said, pictures: placed(said.pictures) } : said;
        if (line.role === "user" && when !== undefined)
          return {
            ...line,
            tail: [
              ...(line.pictures ? [["q", pictureWords(line.pictures.length)] as const] : []),
              ["q", ageWords(when, at)],
            ],
          };
        // What was said before he chose another model was said by the one it began on.
        if (line.role === "assistant" && !line.tail) return { ...line, tail: by(one.first) };
        return line;
      });
      const words = chatLines(said, at);
      // What waits stands under everything, as it does in a real conversation.
      for (const { text, pictures, number } of one.queued)
        words.push(waitingLine({ text, pictures: placed(pictures), way: "later", number }));
      if (!words.length)
        words.push({ role: "notice", text: `Start a conversation with ${job.short}.` });
      return recent(words, job.short);
    }

    function paint() {
      if (closed) return;
      const steps = one.parts.filter((part): part is Deed => "tool" in part);
      log.settle(steps.map((_, index) => String(index)));
      emit(chatFrame(turn, true, job.short, lines(), log.place));
      count(lines);
      log.publish(steps.map((deed, index) => [String(index), deed] as const));
      const { waits } = one;
      const sheet = waits?.kind === "ask" ? waits.sheet : "";
      const offers = waits?.kind === "ask" ? waits.offers : [];
      const reason = waits?.kind === "ask" ? waits.reason : undefined;
      if (sheet !== shownAsk) emit(askFrame(turn, ++serial, sheet, offers, reason));
      shownAsk = sheet;
      if (waits?.kind === "question" && !asking)
        asking = askQuestions(sundayQuestions, turn, emit, (answers) => {
          one.waits = undefined;
          asking = undefined;
          heard.answered(contact.key);
          const said = answers.map(({ question, words }) => `${question.header}: ${words}`);
          one.parts.push({ role: "user", text: said.join("\n"), at: Date.now() });
          heard.sent(contact.key);
          stand(one, "working");
          paint();
          play(
            one,
            "Sundays are open for bookings now, and I have written to the people you chose.",
          );
        });
      if (waits?.kind !== "question" && asking) {
        asking.close();
        asking = undefined;
        emit(questionFrame(turn, questionsEnd));
      }
      facts({ running: one.job.state === "working" });
    }

    one.talk = { paint, landed: () => emit(["replied", turn].join("\t")) };
    const rows: ChangedRow[] = (one.files ?? []).map((file) => ({
      path: file.path,
      ...countsOf(hunkRows(file)),
    }));
    paint();
    // The change a request asks for stands in the panel beside it, though no file has changed.
    const wanted = one.waits?.kind === "ask" && one.waits.change;
    const proposed = wanted
      ? [{ path: one.waits?.kind === "ask" ? one.waits.subject : "", ...wanted, truncated: false }]
      : [];
    const proposedRows = proposed.map((file) => ({ path: file.path, ...countsOf(hunkRows(file)) }));
    emit(changesFrame(turn, 1, wanted ? proposedRows : rows, Boolean(wanted)));
    if (request && one === first && one.job.state === "working")
      soon(one, stretch.ask, () => {
        settle(one);
        wait(one, asked(one, "bun add @date-fns/tz", sampleReason));
        stand(one, "needs-you");
        paint();
      });
    if (one.fresh) {
      one.fresh = false;
      heard.sent(contact.key);
      play(one, one.answer);
    }
    // A minute on, the ages beside what he said are a minute older.
    let aged = JSON.stringify(lines().filter(({ role }) => role === "user"));
    const ages = setInterval(() => {
      const next = JSON.stringify(lines().filter(({ role }) => role === "user"));
      if (next !== aged) paint();
      aged = next;
    }, 20_000);

    return {
      send(next, text, paths = [], way = "later") {
        if (next <= last) return;
        last = next;
        const accept = (words: string) => emit(["sent", turn, next, 1, words].join("\t"));
        const refuse = (why: string) => emit(["sent", turn, next, 0, why].join("\t"));
        if (text === undefined || (text === "" && !paths.length))
          return refuse("Not sent. Check the conversation and draft.");
        const go = (pictures: readonly Shown[] = []) => {
          const atWork = one.ahead.size > 0 && one.job.state === "working";
          // Sent to wait, or sent while it waits for his answer: kept until it is done with
          // what it is at, as a real engine keeps it, and shown as waiting. So is anything
          // sent to a job at work that no agent program works: nothing goes into that work.
          const waits = way === "later" || !takesWords(one);
          if (one.waits !== undefined || (atWork && waits)) {
            one.queued.push({ number: ++numbered, text, pictures });
            accept(sentWords("later", job.short));
            paint();
            return;
          }
          // At rest it starts on his words; at work it takes them up where it is.
          idle(one);
          settle(one);
          const said = { role: "user" as const, text, at: Date.now() };
          one.parts.push(pictures.length ? { ...said, pictures } : said);
          heard.sent(contact.key);
          accept(atWork ? sentWords("now", job.short) : "");
          stand(one, "working");
          paint();
          play(one, one.answer);
        };
        if (!paths.length) return go();
        void drafts.read(paths).then(async (read) => {
          if (closed) return;
          if (typeof read === "string") return refuse(read);
          go(await keepSent(one.job.id, read));
        });
      },
      back(number) {
        const at = one.queued.findIndex((waiting) => waiting.number === number);
        const [taken] = at < 0 ? [] : one.queued.splice(at, 1);
        if (!taken) return emit(backFrame(turn, number, false, notTakenBack.gone));
        paint();
        const files = placed(taken.pictures).map(({ path }) => path);
        emit(backFrame(turn, number, true, "", files));
      },
      answer(answered, place, note) {
        const { waits } = one;
        const offer = waits?.kind === "ask" ? waits.offers[place] : undefined;
        if (waits?.kind !== "ask" || !offer || answered !== serial) return;
        heard.answered(contact.key);
        one.waits = undefined;
        const allowed = !refuses(offer);
        const { tool, subject } = waits;
        // The step that waited is taken now, or is not.
        const waited = one.parts.findLastIndex(
          (part) => "tool" in part && part.state === "doing" && part.note === waitsForYou,
        );
        const taken: Deed = allowed
          ? { tool, subject, state: "did", ms: 1_200, output: ["Offline sample. Nothing ran."] }
          : { tool, subject, state: "slip", note: notAllowed };
        if (waited < 0) one.parts.push(taken);
        else one.parts[waited] = taken;
        // What he wrote to go with a no is what he says next.
        const said = allowed ? "" : (note?.trim() ?? "");
        if (said) one.parts.push({ role: "user", text: said, at: Date.now() });
        if (ends(offer)) {
          one.parts.push({ role: "status", text: "You stopped the work." });
          heard.ended(contact.key);
          stand(one, "stopped");
          paint();
          return;
        }
        stand(one, "working");
        paint();
        play(
          one,
          allowed
            ? one.answer
            : said
              ? "Then I will do that instead, and leave this."
              : "Then I will do it without that. Both times are on the card.",
        );
      },
      reply(asked, picks, own) {
        asking?.reply(asked, picks, own);
      },
      write: (on) => heard.write(contact.key, on),
      stop() {
        if (one.job.state !== "working") return;
        idle(one);
        settle(one, { state: "slip", note: "stopped" });
        one.parts.push({ role: "status", text: "You stopped the work." });
        heard.ended(contact.key);
        stand(one, "stopped");
        paint();
        // What waited behind the work he stopped is taken up next, as the engine takes it.
        takeNext(one);
      },
      change(index) {
        const file = (proposed.length ? proposed : one.files)?.[index];
        if (file) emit(changeFrame(turn, 1, index, hunkRows(file)));
      },
      changed(revision, index) {
        const file = revision === 1 ? (proposed.length ? proposed : one.files)?.[index] : undefined;
        return (
          file && {
            path: file.path,
            line: firstChanged(hunkRows(file)),
            waits: proposed.length > 0,
          }
        );
      },
      run: log.open,
      dispose() {
        closed = true;
        one.talk = undefined;
        asking?.close();
        clearInterval(ages);
        count(() => []);
        heard.write(contact.key, false);
      },
    };
  }

  /**
   * His pictures stay with his words as they do in a real conversation: each draft is kept under
   * a name made from what it holds, and only then do the drafts go.
   */
  async function keepSent(conversation: string, sent: Pictures): Promise<Shown[]> {
    const keeping = sent.files.map(({ path, mediaType, bytes }, at) => {
      const digest = createHash("sha256").update(sent.images[at]?.data ?? "");
      const id = digest.digest("hex").slice(0, 32);
      return kept.adopt(conversation, { type: "image", mediaType, bytes, id }, path);
    });
    const now = await Promise.all(keeping);
    await sent.clear();
    return now.map((one) => one ?? nowhere);
  }

  function chosen(job: Job | undefined) {
    return held.find((one) => one.job.id === job?.id)?.picks ?? home;
  }

  /** The editor he last opened something in, for as long as the sample runs. */
  let editor: string | undefined;
  /** The sample jobs whose made-up files are written, or on their way. */
  const written = new Map<string, Promise<string>>();

  /**
   * What of a sample job may leave the window. Its project is a folder among the temporary files
   * that holds the files the job changed, written when he first opens something of it; its editors
   * are made up, and the sample's window only notes what it would have started.
   */
  function outside(job: Job): Outside {
    const one = held.find((other) => other.job.id === job.id);
    const named = /^[\w][\w .-]*$/.test(job.project) && job.project !== noProject;
    const root = workFolder && one && named ? join(workFolder, job.project) : undefined;
    const programs = join(workFolder ?? "", "programs");
    const editors: Editor[] = [
      { id: "cursor", name: "Cursor", exe: join(programs, "cursor", "Cursor.exe") },
      ...(busy
        ? [{ id: "code", name: "VS Code", exe: join(programs, "Microsoft VS Code", "Code.exe") }]
        : []),
    ];
    return {
      has: root !== undefined,
      name: job.project,
      async folder() {
        if (!root) return undefined;
        // Written once for each job, however often it is asked for.
        let made = written.get(job.id);
        if (!made) {
          made = (async () => {
            await mkdir(root, { recursive: true });
            for (const file of one?.files ?? []) {
              if (file.after === null) continue;
              const path = join(root, file.path);
              await mkdir(dirname(path), { recursive: true });
              await writeFile(path, file.after);
            }
            return root;
          })();
          written.set(job.id, made);
        }
        return made;
      },
      editors: async () => editors,
      last: () => editor,
      used(id) {
        editor = id;
      },
    };
  }

  function picks(job: Job | undefined): Pick[] {
    const now = chosen(job);
    const { agent, effort } = now;
    const model = agents.find(({ id }) => id === agent);
    const words = (list: readonly Choice[], id: string) =>
      list.find((choice) => choice.id === id)?.name ?? "";
    const person = cast.findIndex(({ key }) => key === home.creature);
    return [
      ...(job
        ? []
        : [
            { id: "project" as const, words: home.project || "No project", free: true },
            ...(shorts[person]
              ? [{ id: "creature" as const, words: shorts[person], free: cast.length > 1 }]
              : []),
          ]),
      { id: "agent", words: model?.group ?? "", quiet: model?.name, free: true },
      { id: "effort", words: words(efforts, effort), free: true },
      modePick(samplePrograms[groupOf(agent)], now.asks),
    ];
  }

  function choices(job: Job | undefined, picker: Picker): Choice[] {
    const now = chosen(job);
    const mark = (list: readonly Choice[], id: string) =>
      list.map((choice) => ({ ...choice, chosen: choice.id === id }));
    switch (picker) {
      case "project":
        // Before there is any project the live window's own rows say so.
        if (newcomers && !held.length) return projectChoices([], place);
        return [
          ...mark(
            [...new Set([home.project, ...held.map((one) => one.job.project)])].map((project) => {
              const count = held.filter((one) => one.job.project === project).length;
              const note = count === 1 ? "1 job" : `${count} jobs`;
              return { id: project, name: project, note };
            }),
            home.project,
          ),
          { id: folderChoice, name: "Choose a folder…", note: "Opens another project" },
        ];
      case "creature":
        return cast.map(({ key, name }) => {
          const busyWith = held.find(
            (one) => one.job.creature === key && one.job.state === "working",
          );
          return {
            id: key,
            name,
            note: busyWith ? `At work on “${busyWith.job.title}”` : "At home",
            chosen: key === home.creature,
          };
        });
      case "agent":
        return mark(agents, now.agent);
      case "effort":
        return mark(efforts, now.effort);
      case "asks":
        return modeChoices(samplePrograms[groupOf(now.agent)], now.asks);
    }
  }

  const desk: Desk = {
    snapshot: () => ({ items }),
    people: async () => cast,
    jobs: () => held.map(({ job }) => job),
    open,
    words(job) {
      const one = held.find((other) => other.job.id === job.id);
      const model = agents.find(({ id }) => id === one?.picks.agent);
      return {
        ...{ branch: one?.branch ?? "", agent: model?.group ?? "", model: model?.name ?? "" },
        program: one !== undefined && takesWords(one),
      };
    },
    outside,
    files(job) {
      // The sample's projects have made-up listings of their own; with no project, none.
      const project = job ? job.project : home.project;
      const named = /^[\w][\w .-]*$/.test(project) && project !== noProject;
      if (!named || (job && !held.some((one) => one.job.id === job.id))) return undefined;
      return { key: `sample\n${project}`, read: sampleTree(project) };
    },
    picks,
    choices: async (job, picker) => choices(job, picker),
    async take(job, picker, id) {
      const row = choices(job, picker).find((choice) => choice.id === id);
      if (!row) return "That is no longer offered.";
      if (picker === "project" || picker === "creature") {
        if (!job) home[picker] = id === place?.root ? place.name : id;
      } else {
        const now = chosen(job);
        now[picker] = id;
        // Another program has other modes: it starts in its own default.
        now.asks = modeOf(samplePrograms[groupOf(now.agent)], now.asks)?.id ?? "";
      }
      const one = held.find((other) => other.job.id === job?.id);
      one?.talk?.paint();
      return undefined;
    },
    async start(text, paths = []) {
      const contact = cast.find(({ key }) => key === home.creature);
      if (!contact) return "Nobody is here to take it.";
      const read = paths.length ? await drafts.read(paths) : undefined;
      if (typeof read === "string") return read;
      const id = `sample-new-${++made}`;
      const pictures = read ? await keepSent(id, read) : [];
      const at = Date.now();
      const said = { role: "user" as const, text, at };
      const one = hold({
        id,
        // Pictures alone name the job.
        title: titleOf(text) || pictureWords(pictures.length),
        project: home.project,
        creature: contact.name,
        state: "working",
        at,
        branch: "",
        parts: [pictures.length ? { ...said, pictures } : said],
      });
      one.picks = { agent: home.agent, effort: home.effort, asks: home.asks };
      one.fresh = true;
      held.push(one);
      relist();
      changed();
      return one.job;
    },
    plans: () =>
      newcomers && !(works && cast.length)
        ? []
        : empty || newcomers
          ? [samplePlan("Claude", [["5 hours", 4, "Starts again at 16:40"]])]
          : [
              samplePlan("Claude", [
                ["5 hours", 59, "Starts again at 16:40"],
                ["Weekly", 31, "Starts again Friday at 09:00"],
                // A plan may count one model by itself, too.
                ...(busy ? ([["Weekly, Fable", 22, "Starts again Friday at 09:00"]] as const) : []),
              ]),
              samplePlan("ChatGPT", [
                ["Weekly", 85, "Starts again Thursday at 09:00"],
                ["5 hours", 12, "Starts again at 18:05"],
              ]),
            ],
    market: () => (busy || newcomers || empty ? emptyMarket : sampleMarket(now)),
    async folder(path) {
      place = { name: path.split(/[\\/]/).findLast((part) => part !== "") ?? path, root: path };
      home.project = place.name;
      return undefined;
    },
    async begin(gates) {
      if (!minute) return;
      await playFirst(minute, gates, {
        wait: (ms) => new Promise((done) => later(ms, done)),
        street: () => hearing,
        come(creature) {
          cast = [...cast, creature];
          shorts = shortNames(cast.map(({ name }) => name));
          home.creature = creature.key;
          changed(true);
        },
        found() {
          works = true;
          changed();
        },
      });
    },
    watch(tell, lost, heard) {
      if (away && looksLeft === undefined) {
        later(6_000, () => {
          looksLeft = 3;
          lost();
        });
      }
      hearing = heard;
      changed = tell;
      const asker = request ? held.find((one) => one.job.id === "sample-sundays") : undefined;
      if (asker)
        later(stretch.question, () => {
          if (asker.job.state !== "working") return;
          settle(asker, { note: "31 passed" });
          asker.waits = { kind: "question" };
          stand(asker, "needs-you");
          asker.talk?.paint();
        });
      return () => {
        changed = () => {};
        for (const cancel of [...ahead]) cancel();
      };
    },
  };
  return desk;
}

/** Waiting as he sees it: by the real clock, each wait as long as it is, times `pace`. */
function realClock(pace: number): SampleClock {
  return (ms, then) => {
    const timer = setTimeout(then, ms * pace);
    return () => clearTimeout(timer);
  };
}

function groupOf(agent: string) {
  return agents.find(({ id }) => id === agent)?.group ?? "";
}

/** Whether an agent program works a sample job, and so takes words into its work itself. */
function takesWords({ picks }: Held) {
  return samplePrograms[groupOf(picks.agent)] !== undefined;
}

/** The agent and model, as they stand beside a creature's name. */
function by(agent: string): NonNullable<ChatLine["tail"]> {
  const model = agents.find(({ id }) => id === agent);
  return model ? [["q", `${model.group} ${model.name}`]] : [];
}

/** A job is named by the first line of what he asked for. */
export function titleOf(text: string) {
  const line = text.trim().split(/\r?\n/)[0]?.trim() ?? "";
  const words = [...line];
  if (words.length <= 60) return line;
  const cut = words.slice(0, 60).join("");
  return `${cut.slice(0, Math.max(30, cut.lastIndexOf(" "))).trimEnd()}…`;
}

function sheetOf(
  one: Held,
  tool: string,
  subject: string,
  note: string,
  change?: SampleAsk["change"],
) {
  const sheet = review({
    sessionId: one.job.id,
    callId: "sample-ask",
    tool,
    arguments:
      tool === "bash"
        ? { command: subject }
        : tool === "file_change"
          ? { root: subject }
          : { path: subject },
    askedAt: new Date(one.job.at).toISOString(),
    ...(change ? { preview: { path: subject, before: change.before, after: change.after } } : {}),
  });
  if (!sheet) throw new Error("Invalid sample request");
  const [question, , ...rest] = sheet.split("\x1f");
  return [question, note, ...rest.slice(1)].join("\x1f");
}

/** Whether a sample answer turns the request down, and whether it ends the work with that. */
function refuses({ id, plain }: Offer) {
  return plain === "deny" || ends({ id });
}
function ends({ id }: { readonly id: string }) {
  return id === "stop" || id === "cancel";
}

function itemOf(job: Job, delivery: string | null): FeedItem {
  const at = new Date(job.at).toISOString();
  const waits = job.state === "needs-you";
  const over = !waits && job.state !== "working";
  return {
    id: job.id,
    seq: 1,
    creature: job.name,
    about: { kind: "thread" },
    title: job.title,
    state: job.state === "paused" || job.state === "idle" ? "replied" : job.state,
    line: { at, since: at, by: "creature", text: job.title },
    needs: waits ? { kind: "ask", callId: "sample-ask", tool: "bash" } : null,
    tier: waits ? "interrupt" : "log",
    held: false,
    stale: false,
    session: job.id,
    project: job.project,
    directory: "C:/Stead sample",
    delivery,
    files: [],
    set: null,
    at,
    stateAt: at,
    changedAt: at,
    settledAt: over ? at : null,
    seenAt: null,
    openedAt: null,
    quietedAt: null,
    putAwayAt: null,
    aged: false,
  };
}

/** A made-up plan, its fullest limit first. */
function samplePlan(name: string, limits: readonly (readonly [string, number, string])[]): Plan {
  const listed = limits.map(([label, percent, resets]) => ({ label, percent, resets }));
  return {
    name,
    percent: listed[0]?.percent ?? 0,
    resets: listed[0]?.resets ?? "",
    limits: listed,
  };
}
