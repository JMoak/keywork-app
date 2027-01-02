import { isDeepStrictEqual } from "node:util";
import type { FeedItem } from "@keywork-app/protocol";
import { atRowsFrame, type Files, makeFiles } from "./at.ts";
import { type Ahead, glideOf, type TownStage, townStage } from "./blocks.ts";
import { type Desk, folderChoice } from "./desk.ts";
import { createDoings } from "./doings.ts";
import { folderTitle } from "./first.ts";
import { type Gates, makeGates } from "./gates.ts";
import { type Job, jobKey, jobsFrame, listsFrame, signsFrame, wantsHim } from "./jobs.ts";
import { liveDesk } from "./live.ts";
import { makeNews } from "./news.ts";
import {
  type Finder,
  fileOut,
  linkPressed,
  makeNames,
  type Names,
  namesFrame,
  outFrame,
  words as outWords,
  placeRows,
  placeTaken,
  type Settled,
} from "./out.ts";
import {
  type Choice,
  choicesFrame,
  controlsFrame,
  isPicker,
  type Picker,
  pickerNumbers,
  placePicker,
  plansFrame,
} from "./picks.ts";
import { type Drafts, noDrafts, picturePath } from "./pictures.ts";
import { type Kept, noKept } from "./pictures-kept.ts";
import { type Practice, sampleDesk } from "./practice.ts";
import { looksAgain } from "./returning.ts";
import { busySample, emptySample, requestSample } from "./sample.ts";
import { writeSamplePictures } from "./sample-pictures.ts";
import { clean, NotOpened, type Snapshot } from "./source.ts";
import { draft, makeTalk, repliesIn, type Talk, type TalkFacts, wordsBeside } from "./talk.ts";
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
  /**
   * What lets a job's files and folder leave the window: for a home what finds his editors, and
   * for the sample the folder its made-up projects may be written in. Without either nothing
   * leaves but a web link.
   */
  outside: { readonly finder?: Finder; readonly work?: string } = {},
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
  let open:
    | {
        turn: number;
        job: Job;
        asked: boolean;
        facts?: TalkFacts;
        talk?: Talk;
        /** What finds the files its replies name plainly, where the job has a folder. */
        names?: Names | undefined;
      }
    | undefined;
  // What was last offered in a picker, so a row he takes is the row he was shown.
  const numberedChoices = pickerNumbers();
  let readingChoices = 0;
  let offered: { turn: number; picker: Picker; visible: ReadonlyMap<string, Choice> } | undefined;
  // And what was last offered behind the project's name in the open job's head.
  let places: { turn: number; rows: readonly Choice[] } | undefined;
  /**
   * The files of the place he writes for, gathered since he first typed `@` there, and what he
   * has typed after it while its list shows. They are kept while he stays in that place and
   * the open job's changes are the same.
   */
  let naming:
    | { key: string; files: Files; asked?: { turn: string; typed: string } | undefined }
    | undefined;
  let namedRows = "";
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
    if (!desk) return;
    const turn = open?.turn ?? talk.turn();
    publish(controlsFrame(turn, desk.picks(open?.job, open?.facts)));
    // Whether `@` names a file where he writes now: in a job of a project, or at home with a
    // project chosen for the next one.
    publish(["at", turn, desk.files?.(open?.job) ? 1 : 0].join("\t"));
  }

  /** The files there were to name are forgotten: they are gathered anew when he next asks. */
  function forgetFiles() {
    naming?.files.dispose();
    naming = undefined;
  }

  /** Tells the window what matches what he typed after the `@`, when that is other than before. */
  function tellFiles() {
    const asked = naming?.asked;
    if (disposed || !naming || !asked || asked.turn !== String(talk.turn())) return;
    const line = atRowsFrame(asked.turn, naming.files.find(asked.typed));
    if (line !== namedRows) emit(line);
    namedRows = line;
  }

  /** He typed after an `@`: what matches is told now, and again as more of it is gathered. */
  function findFiles(turn: string | undefined, hex: string | undefined) {
    const typed = hex === "-" ? "" : draft(hex);
    if (!desk || turn !== String(talk.turn()) || typed === undefined || typed.length > 400) return;
    const source = desk.files?.(open?.job);
    if (!source) return forgetFiles();
    if (naming?.key !== source.key) {
      forgetFiles();
      const files = makeFiles(source);
      naming = { key: source.key, files };
      files.onMore(() => {
        if (naming?.files === files) tellFiles();
      });
    }
    naming.asked = { turn, typed };
    namedRows = "";
    tellFiles();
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
        // Whether an agent program works it: only then may his words go into its work.
        words.program ? 1 : 0,
        // Whether it has a folder of its own that he can open from its head.
        desk.outside?.(job).has ? 1 : 0,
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
    open?.names?.dispose();
    open = undefined;
    emit(["home", turn].join("\t"));
    emit(["notice", turn, words].join("\t"));
    return undefined;
  }

  function leaveJob() {
    if (open) seen.set(open.job.id, Date.now());
    open?.names?.dispose();
    if (open) forgetFiles();
    open = undefined;
  }

  /**
   * What looks for the files a job's replies name plainly, in the job's own folder: it hears the
   * conversation's lines as they go to the window. A name is looked for once when it is first
   * said, and all of them again when a reply has ended and when the job's changes are others
   * than before.
   */
  function namesOf(entered: NonNullable<typeof open>) {
    const outside = desk?.outside?.(entered.job);
    if (!outside?.has) return undefined;
    const names = makeNames(
      () => outside.folder(),
      (there) => {
        if (!disposed && open === entered) emit(namesFrame(entered.turn, there));
      },
    );
    let changes = "";
    return {
      names,
      hear(line: string) {
        const kind = line.slice(0, line.indexOf("\t"));
        // The line is kept as it is, and read for its replies only when it is looked at.
        if (kind === "chat") names.heard(() => repliesIn(line));
        else if (kind === "replied") names.look();
        else if (kind === "changes") {
          // The list is told again with every reading; only another list is a change.
          const [, , , ...list] = line.split("\t");
          if (list.join("\t") !== changes) names.look();
          changes = list.join("\t");
        }
      },
    };
  }

  /** Opens a job's conversation under a turn of the window's. */
  function enter(job: Job, turn: number) {
    if (!desk) return undefined;
    leaveJob();
    const asked = wantsHim(job, { now: Date.now(), seen });
    const entered: NonNullable<typeof open> = { turn, job, asked };
    open = entered;
    offered = undefined;
    places = undefined;
    // The window hears of the job and its pickers before the first line of its conversation.
    publishJob();
    publishControls();
    const named = namesOf(entered);
    entered.names = named?.names;
    // Another place has other files to name.
    forgetFiles();
    let changes: string | undefined;
    try {
      const conversation = desk.open(
        job,
        turn,
        (line) => {
          if (disposed || open !== entered) return;
          emit(line);
          named?.hear(line);
          // Once the job's changes are others than they were, so may its files be.
          if (line.startsWith("changes\t")) {
            const [, , , ...list] = line.split("\t");
            if (changes !== undefined && list.join("\t") !== changes) forgetFiles();
            changes = list.join("\t");
          }
        },
        doings,
        (facts) => {
          if (disposed || open !== entered) return;
          // Work that is over, however it ended, may have left files that its words name.
          if (entered.facts?.running && !facts.running) entered.names?.look();
          entered.facts = facts;
          publishJob();
          publishControls();
        },
      );
      entered.talk = conversation;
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

  async function publishTown(current: number) {
    stage = undefined;
    const from = desk;
    if (!from) return;
    const people = await from.people().catch(() => []);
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
    forgetFiles();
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
    void publishTown(revision);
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
        ? liveDesk(await attach(folder, gatesBefore), drafts, kept, outside.finder)
        : sampleDesk(practice, drafts, kept, outside.work);
      if (disposed || request !== revision) return;
      if (attach) await next.people().catch(() => []);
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

  /** Tells the window what to start for the job that was open then, or says why nothing is. */
  function leave(at: NonNullable<typeof open>, settled: Settled) {
    if (disposed || open !== at) return;
    if (typeof settled === "string") emit(["notice", at.turn, clean(settled, 400)].join("\t"));
    else emit(outFrame(at.turn, settled));
  }

  /** The open job, where the window's act was made in its turn. */
  function openAt(turn: string | undefined) {
    return desk && open && turn === String(open.turn) && turn === String(talk.turn())
      ? { at: open, outside: desk.outside?.(open.job) }
      : undefined;
  }

  /** A link in the conversation was pressed: a web link, or a file the creature named. */
  async function linkOut(turn: string | undefined, hex: string | undefined) {
    const here = openAt(turn);
    const target = draft(hex);
    if (!here || target === undefined || target.length > 4_000) return;
    const settled = await linkPressed(target, here.outside).catch(() => outWords.notAFile);
    leave(here.at, settled);
  }

  /** A changed file was opened from the side panel, by its place in the list he was shown. */
  async function changeOut(turn: string | undefined, revision: string, index: string) {
    const here = openAt(turn);
    if (!here || !/^\d{1,15}$/.test(revision) || !/^(0|[1-9]\d{0,4})$/.test(index)) return;
    const file = here.at.talk?.changed?.(Number(revision), Number(index));
    if (!file) return leave(here.at, outWords.changed);
    const missing = file.waits ? outWords.notYet : outWords.gone;
    const settled = await fileOut(file.path, file.line, here.outside, missing).catch(
      () => outWords.notAFile,
    );
    leave(here.at, settled);
  }

  /** The menu behind the project's name: its rows, and then the one he took. */
  async function place(turn: string, act: string | undefined, value: string) {
    const here = openAt(turn);
    if (!here) return;
    if (act === "open") {
      const rows = await placeRows(here.outside).catch(() => []);
      if (disposed || open !== here.at) return;
      places = { turn: here.at.turn, rows };
      const numbered = rows.map((row, index) => ({ ...row, id: String(index) }));
      const none = "This job has no project folder.";
      emit(choicesFrame(here.at.turn, placePicker, numbered, "", none));
      return;
    }
    if (act !== "take" || !/^(0|[1-9]\d?)$/.test(value)) return;
    const row = places?.turn === here.at.turn ? places.rows[Number(value)] : undefined;
    places = undefined;
    if (!row) return;
    leave(here.at, await placeTaken(row.id, here.outside).catch(() => outWords.projectGone));
  }

  async function choose(args: readonly string[]) {
    const [turn, picker, act, value, ...rest] = args;
    const from = desk;
    if (from && !rest.length && turn && picker === placePicker && value)
      return place(turn, act, value);
    if (!from || rest.length || turn !== String(talk.turn()) || !isPicker(picker) || !value) return;
    const at = open;
    if (act === "open") {
      const typed = value === "-" ? "" : draft(value);
      if (typed === undefined) return;
      const reading = ++readingChoices;
      const rows = await from.choices(at?.job, picker, at?.facts).catch(() => []);
      if (disposed || desk !== from || open !== at || reading !== readingChoices) return;
      if (turn !== String(talk.turn())) return;
      const { frame, visible } = numberedChoices(talk.turn(), picker, rows, typed);
      offered = { turn: talk.turn(), picker, visible };
      emit(frame);
      return;
    }
    if (act !== "take" || offered?.turn !== talk.turn() || offered.picker !== picker) return;
    const row = offered.visible.get(value);
    if (!row) return;
    readingChoices++;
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
      case "out-link":
        if (args.length === 2) void linkOut(args[0], args[1]);
        return;
      case "out-change":
        if (args.length === 3) void changeOut(args[0], args[1] ?? "", args[2] ?? "");
        return;
      case "at-find":
        if (args.length === 2) findFiles(args[0], args[1]);
        return;
      case "at-shut":
        // Its list is shut: nothing more is told of it until he asks again.
        if (args.length === 1 && naming) naming.asked = undefined;
        return;
      case "out-installed":
        // What Windows' record of installed programs names, as the window read it for a home.
        if (attach && args.length <= 64)
          outside.finder?.installed(args.flatMap((hex) => draft(hex) ?? []));
        return;
      default:
        if (desk) talk.receive(input);
    }
  }

  return {
    receive,
    dispose() {
      disposed = true;
      open?.names?.dispose();
      forgetFiles();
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
