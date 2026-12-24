import { isDeepStrictEqual } from "node:util";
import type { FeedItem } from "@keywork-app/protocol";
import { type Ahead, glideOf, type TownStage, townStage } from "./blocks.ts";
import { type Desk, folderChoice } from "./desk.ts";
import { createDoings } from "./doings.ts";
import { folderTitle } from "./first.ts";
import { type Gates, makeGates } from "./gates.ts";
import { type Job, jobKey, jobsFrame, listsFrame, signsFrame, wantsHim } from "./jobs.ts";
import { liveDesk } from "./live.ts";
import { makeNews } from "./news.ts";
import {
  type Choice,
  choicesFrame,
  controlsFrame,
  isPicker,
  type Picker,
  plansFrame,
} from "./picks.ts";
import { type Drafts, noDrafts, picturePath } from "./pictures.ts";
import { type Kept, noKept } from "./pictures-kept.ts";
import { type Practice, sampleDesk } from "./practice.ts";
import { looksAgain } from "./returning.ts";
import { busySample, emptySample, requestSample } from "./sample.ts";
import { writeSamplePictures } from "./sample-pictures.ts";
import { clean, NotOpened, type Snapshot } from "./source.ts";
import { draft, makeTalk, type TalkFacts, wordsBeside } from "./talk.ts";
import { type Contact, townFrame } from "./town.ts";

/** How often the words for a job's age are looked at again. */
const agesMs = 20_000;

/** Speaks with one window: about the home behind `attach`, or without one about the sample. */
export function session(
  folder: string | undefined,
  emit: (line: string) => void,
  attach?: (folder: string | undefined, gates: Gates) => Promise<Snapshot>,
  makeStage: (...given: Parameters<typeof townStage>) => TownStage = townStage,
  practice: Practice = { busy: busySample, request: requestSample, empty: emptySample },
  /** Where the window keeps the pictures of unsent messages; without it none can be sent. */
  drafts: Drafts = noDrafts,
  /** Where the reader keeps the pictures of sent ones; without it his words name them and show none. */
  kept: Kept = noKept,
) {
  let desk: Desk | undefined;
  let revision = 0;
  let disposed = false;
  let stop = () => {};
  let stage: TownStage | undefined;
  let cast: readonly Contact[] = [];
  let shown: readonly FeedItem[] = [];
  let find = "";
  const seen = new Map<string, number>();
  const looks = looksAgain();
  const news = makeNews();
  let returning: ReturnType<typeof setTimeout> | undefined;
  let open: { turn: number; job: Job; asked: boolean; facts?: TalkFacts } | undefined;
  // What was last offered in a picker, so a row he takes is the row he was shown.
  let offered: { turn: number; picker: Picker; rows: readonly Choice[] } | undefined;
  const last = new Map<string, string>();
  const doings = createDoings(() => {
    // What the open conversation is doing between feed changes wakes the town.
    if (!disposed && stage) emit(["wake", revision].join("\t"));
  });
  const talk = makeTalk(openJob, () => {
    leaveJob();
    publishJobs();
    publishControls();
    publishSigns();
  });
  const cards = makeGates((line) => {
    if (!disposed) emit(line);
  }, doings);
  const ages = setInterval(() => {
    publishJobs();
    publishPlans();
  }, agesMs);

  /** Sends a line only when it differs from the last of its kind. */
  function publish(line: string) {
    const kind = line.slice(0, line.indexOf("\t"));
    if (last.get(kind) === line) return;
    last.set(kind, line);
    emit(line);
  }

  function publishJobs() {
    if (!desk) return;
    const held = open && { id: open.job.id, asked: open.asked };
    const jobs = desk.jobs();
    publish(jobsFrame(revision, jobs, { now: Date.now(), find, open: held, seen }));
    for (const line of news(jobs)) emit(line);
  }

  function publishPlans() {
    if (desk) publish(plansFrame(desk.plans()));
  }

  function publishControls() {
    if (desk) publish(controlsFrame(open?.turn ?? talk.turn(), desk.picks(open?.job, open?.facts)));
  }

  function publishJob() {
    if (!desk || !open) return;
    const { turn, job, facts } = open;
    const words = desk.words(job, facts);
    publish(
      [
        "job",
        turn,
        jobKey(job.id),
        clean(job.title, 400),
        clean(job.project, 120),
        clean(words.branch, 120),
        // Helpers it sent off keep a job at work after its own reply is over.
        facts?.running || (job.working ?? (!facts && job.state === "working")) ? 1 : 0,
        clean(words.agent, 60),
        clean(words.model, 120),
        job.creature,
        clean(job.short, 130),
      ].join("\t"),
    );
  }

  function publishSigns() {
    const street = stage?.street?.();
    if (!desk || !street) return;
    const keys = cast.map(({ key }) => key);
    const project = desk.picks(undefined, undefined).find(({ id }) => id === "project")?.words;
    const here = open ? { open: open.job.id } : { project };
    publish(signsFrame(revision, street, keys, desk.jobs(), here));
  }

  function openJob(key: string, turn: number) {
    const job = desk?.jobs().find(({ id }) => jobKey(id) === key);
    if (job) return enter(job, turn);
    return away(turn, "This job is no longer here.");
  }

  /** The job cannot be shown: the window goes home and says why. */
  function away(turn: number, words: string) {
    open = undefined;
    emit(["home", turn].join("\t"));
    emit(["notice", turn, words].join("\t"));
    return undefined;
  }

  function leaveJob() {
    if (open) seen.set(open.job.id, Date.now());
    open = undefined;
  }

  /** Opens a job's conversation under a turn of the window's. */
  function enter(job: Job, turn: number) {
    if (!desk) return undefined;
    leaveJob();
    const asked = wantsHim(job, { now: Date.now(), seen });
    const entered: NonNullable<typeof open> = { turn, job, asked };
    open = entered;
    offered = undefined;
    // The window hears of the job and its pickers before the first line of its conversation.
    publishJob();
    publishControls();
    try {
      const conversation = desk.open(
        job,
        turn,
        (line) => {
          if (!disposed && open === entered) emit(line);
        },
        doings,
        (facts) => {
          if (disposed || open !== entered) return;
          entered.facts = facts;
          publishJob();
          publishControls();
        },
      );
      publishJobs();
      publishSigns();
      return conversation;
    } catch {
      return away(turn, "This conversation cannot be opened here.");
    }
  }

  async function draw(
    rev: string | undefined,
    id: string | undefined,
    tokens: string[],
    dimensions: string[],
  ) {
    if (!stage || rev !== String(revision) || !id || !/^\d{1,16}$/.test(id)) return;
    // The picture the window holds (0 for none), so the reader sends what changed since; how
    // many pictures it may be sent ahead; and how long its turn has been gliding (- for none).
    const [held, ahead, glide] = tokens;
    if (!held || !/^\d{1,16}$/.test(held) || !ahead || !/^\d{1,2}$/.test(ahead)) return;
    if (!glide || !/^(-|\d{1,6})$/.test(glide)) return;
    const paint = stage;
    let data = "";
    const later: Ahead[] = [];
    const request = dimensions.map(Number);
    const serial = Number(id);
    const base = Number(held);
    const turning = glide === "-" ? -1 : Number(glide);
    const keep = (picture: Ahead) => void later.push(picture);
    try {
      data = await paint(request, serial, base, Number(ahead), turning, keep);
    } catch (error) {
      // A reader with the 17-field camera rejects the optional system palette.
      if (
        request.length === 22 &&
        request[17] === 1 &&
        request.slice(18).every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffffff) &&
        error instanceof Error &&
        error.message === "Invalid town camera"
      )
        data = await paint(request.slice(0, 17), serial, base, Number(ahead), turning, keep).catch(
          () => "",
        );
    }
    if (disposed || stage !== paint || rev !== String(revision)) return;
    // While the town turns, each picture says where the turn stands in it.
    const point = turning >= 0 ? glideOf(request, turning).at : undefined;
    emit(["blocks", rev, id, data, ...(point ? [point.turn, point.eye] : [])].join("\t"));
    // The pictures after it, each for its own time, to be shown without asking.
    for (const [k, picture] of later.entries())
      emit(
        ["ahead", rev, id, k + 1, picture.at, picture.turn, picture.eye, picture.hex].join("\t"),
      );
    publishSigns();
  }

  async function publishTown(current: number, refreshRoster = false) {
    stage = undefined;
    const from = desk;
    if (!from) return;
    const people = await from.people(refreshRoster).catch(() => []);
    if (disposed || desk !== from || current !== revision) return;
    cast = people;
    let roster = ["town", current, 0].join("\t");
    try {
      const snapshot = from.snapshot();
      roster = townFrame(current, people, snapshot.items);
      stage = makeStage(people, snapshot, doings);
    } catch {
      stage = async () => "";
      emit("status\tTown unavailable   ·   F5 to retry");
    }
    emit(roster);
    // A creature's names come with the roster, and the rows and pickers carry them.
    publishJobs();
    publishControls();
    publishSigns();
  }

  function detach() {
    stop();
    stop = () => {};
    stage = undefined;
    desk = undefined;
    offered = undefined;
    last.clear();
  }

  function changed(roster = false) {
    if (disposed || !desk) return;
    const { items } = desk.snapshot();
    const same =
      items.length === shown.length && items.every((item, i) => sameResult(item, shown[i]));
    const now = open && desk.jobs().find(({ id }) => id === open?.job.id);
    if (open && now) {
      open.job = now;
      // Once answered it goes back among its project's jobs.
      if (!wantsHim(now, { now: Date.now(), seen })) open.asked = false;
      publishJob();
    }
    publishPlans();
    publishControls();
    if (same && !roster) {
      shown = items;
      publishJobs();
      publishSigns();
      return;
    }
    shown = items;
    revision++;
    publishJobs();
    void publishTown(revision, roster);
  }

  /** The cards of one desk: once another took its place, it neither shows nor takes away any. */
  function gatesWhile(holds: () => boolean): Gates {
    return {
      ask: (gate) => (holds() ? cards.gates.ask(gate) : new Promise(() => {})),
      show(gate) {
        if (holds()) cards.gates.show(gate);
      },
    };
  }

  /** The cards that come before the home is open stand over a street where nobody lives yet. */
  const gatesBefore: Gates = {
    ask(gate) {
      emptyStreet();
      return cards.gates.ask(gate);
    },
    show(gate) {
      if (gate) emptyStreet();
      cards.gates.show(gate);
    },
  };

  function emptyStreet() {
    if (desk || stage) return;
    publish(jobsFrame(revision, [], { now: Date.now(), find }));
    stage = makeStage([], { items: [] }, doings);
    emit(["town", revision, 0].join("\t"));
  }

  /** With a reason it waits for him to try again; without one it is coming back by itself. */
  function lost(reason: readonly string[] = []) {
    if (disposed) return;
    detach();
    cards.gates.show(undefined);
    const words = reason.map((line) => clean(line, 1400));
    emit(["unavailable", ++revision, ...(words.length ? [words.join("\x1f")] : [])].join("\t"));
    if (words.length) emit(`status\t${words.join("   ·   ")}`);
  }

  function comeBack(reason?: readonly string[]) {
    if (disposed) return;
    const wait = looks.wait();
    if (wait === undefined) return lost(reason ?? ["Stead's engine stopped and did not come back"]);
    returning = setTimeout(() => void refresh(true), wait);
  }

  async function refresh(byItself = false) {
    clearTimeout(returning);
    if (!byItself) looks.afresh();
    const request = ++revision;
    const before = open;
    const bare = !desk && stage;
    detach();
    if (bare) emptyStreet();
    try {
      const next = attach
        ? liveDesk(await attach(folder, gatesBefore), drafts, kept)
        : sampleDesk(practice, drafts, kept);
      if (disposed || request !== revision) return;
      if (attach) await next.people(true).catch(() => []);
      if (disposed || request !== revision) return;
      desk = next;
      // Those who come take the place of the empty street, as after any change of who is here.
      if (stage) revision++;
      doings.market = next.market?.() ?? doings.market;
      shown = next.snapshot().items;
      publish(listsFrame());
      publishPlans();
      // The job he had open stays open, under the same turn.
      const again = before && next.jobs().find(({ id }) => id === before.job.id);
      open = undefined;
      const seated = again && enter(again, talk.turn());
      if (seated) talk.opened(talk.turn(), seated);
      publishJobs();
      publishControls();
      if (before && !again) emit(["home", talk.turn()].join("\t"));
      void publishTown(revision);
      emit("status\t");
      looks.found();
      const gone = () => {
        lost();
        comeBack();
      };
      stop = next.watch(changed, gone, doings);
      const gates = gatesWhile(() => desk === next);
      void next.begin?.(gates).catch(() => gates.show(undefined));
    } catch (error) {
      if (disposed || request !== revision) return;
      const reason = error instanceof NotOpened ? error.lines : undefined;
      if (byItself) comeBack(reason);
      else lost(reason ?? ["Stead did not open", "its engine did not answer"]);
    }
  }

  /** His words from home, and after them each picture that rides with them. */
  async function start(turn: string | undefined, hex: string | undefined, files: string[]) {
    const from = desk;
    const next = Number(turn);
    if (!from || !turn || !/^[1-9]\d{0,15}$/.test(turn) || next <= talk.turn()) return;
    // With pictures the words may be none at all, which the line says with `-`.
    const text = files.length ? wordsBeside(hex) : draft(hex);
    const say = (words: string) => emit(["notice", next, words].join("\t"));
    if (text === undefined) return say("Not sent. Write what needs doing first.");
    const outcome = files.length
      ? await from.start(
          text,
          files.map((file) => picturePath(file)),
        )
      : await from.start(text);
    if (disposed || desk !== from || next <= talk.turn()) return;
    if (typeof outcome === "string") return say(outcome);
    find = "";
    const seated = enter(outcome, next);
    if (seated) talk.opened(next, seated);
  }

  async function choose(args: readonly string[]) {
    const [turn, picker, act, value, ...rest] = args;
    const from = desk;
    if (!from || rest.length || turn !== String(talk.turn()) || !isPicker(picker) || !value) return;
    const at = open;
    if (act === "open") {
      const typed = value === "-" ? "" : draft(value);
      if (typed === undefined) return;
      const rows = await from.choices(at?.job, picker, at?.facts).catch(() => []);
      if (disposed || desk !== from || open !== at) return;
      offered = { turn: talk.turn(), picker, rows };
      const numbered = rows.map((row, index) => ({ ...row, id: String(index) }));
      emit(choicesFrame(talk.turn(), picker, numbered, typed));
      return;
    }
    if (act !== "take" || !/^(0|[1-9]\d{0,3})$/.test(value)) return;
    const row = offered?.picker === picker ? offered.rows[Number(value)] : undefined;
    if (!row || offered?.turn !== talk.turn()) return;
    offered = undefined;
    if (row.id === folderChoice) return askFolder();
    const refused = await from.take(at?.job, picker, row.id);
    if (disposed || desk !== from || open !== at) return;
    if (refused) emit(["notice", talk.turn(), clean(refused, 400)].join("\t"));
    talk.reread();
    publishJob();
    publishControls();
    publishPlans();
    publishSigns();
  }

  function askFolder() {
    const creature = desk?.picks(undefined, undefined).find(({ id }) => id === "creature")?.words;
    if (creature) emit(["folder", folderTitle(creature)].join("\t"));
  }

  /** The folder he chose in the window's dialog; `-` is that he chose none. */
  async function takeFolder(hex: string | undefined) {
    const path = draft(hex);
    const from = desk;
    if (!path || !from?.folder) return;
    const refused = await from.folder(path);
    if (disposed || desk !== from) return;
    if (refused) emit(["notice", talk.turn(), clean(refused, 400)].join("\t"));
    publishControls();
    publishSigns();
  }

  /** Where the window may save what he pastes, for as long as this reader runs. */
  async function tellDrafts() {
    const place = await drafts.folder().catch(() => "");
    // A sample names after the folder its own pictures, which it has just written: its window
    // attaches them for its stills, and its long job shows two of them.
    const ready = !attach && place ? await writeSamplePictures(place).catch(() => []) : [];
    if (disposed) return;
    emit(["drafts", clean(place, 1000), ...ready.map((path) => clean(path, 1000))].join("\t"));
    if (ready.length) talk.reread();
  }

  function receive(input: string) {
    if (disposed) return;
    if (input === "refresh") {
      void refresh();
      return;
    }
    const [verb, ...args] = input.split(" ");
    switch (verb) {
      case "blocks":
        void draw(args[0], args[1], args.slice(2, 5), args.slice(5));
        return;
      case "job-find": {
        const typed = args[0] === "-" ? "" : draft(args[0]);
        if (args.length !== 1 || typed === undefined) return;
        find = typed;
        publishJobs();
        return;
      }
      case "job-new":
        if (args.length >= 2) void start(args[0], args[1], args.slice(2));
        return;
      case "drafts":
        if (args.length === 0) void tellDrafts();
        return;
      case "choose":
        void choose(args);
        return;
      case "folder":
        if (args.length === 0) askFolder();
        else if (args.length === 1) void takeFolder(args[0]);
        return;
      case "gate":
        if (args.length === 4) cards.receive(args, draft);
        return;
      default:
        if (desk) talk.receive(input);
    }
  }

  return {
    receive,
    dispose() {
      disposed = true;
      clearInterval(ages);
      clearTimeout(returning);
      talk.dispose();
      detach();
    },
  };
}

function sameResult(item: FeedItem, previous: FeedItem | undefined) {
  if (!previous || previous.id !== item.id) return false;
  return item === previous || isDeepStrictEqual(resultFields(item), resultFields(previous));
}

function resultFields(item: FeedItem) {
  const {
    seq: _seq,
    changedAt: _changed,
    seenAt: _seen,
    openedAt: _opened,
    quietedAt: _quiet,
    tier: _tier,
    held: _held,
    ...result
  } = item;
  return result;
}
