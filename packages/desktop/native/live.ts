// The live engine as a desk. The home lists every job, whichever server holds it; a job is opened
// on its own server, new work goes to a project or stays with the creature at home, and the
// pickers offer what the engine says the programs offer.
import { isDeepStrictEqual } from "node:util";
import { isServedRefusal, type JobsReport, type ModelsReport } from "@keywork-app/protocol";
import { candidateOf } from "../../ui/src/shell/models.ts";
import { sleep } from "../src/main/local-workspaces.ts";
import { folderName } from "../src/main/product.ts";
import {
  agentOf,
  agentsIn,
  canStart,
  effortChoices,
  effortPick,
  isAsking,
  isOffered,
  modelChoices,
  modelPick,
  modelsInUse,
  modelWords,
  somethingAnswers,
} from "./agents.ts";
import { type Desk, itemsDiffer } from "./desk.ts";
import { ear, follower, isHeard } from "./follow.ts";
import type { Job } from "./jobs.ts";
import { heldPicks } from "./kept.ts";
import { jobRows, type LiveJob, noJobs, standingNow } from "./listed.ts";
import { emptyMarket, marketAfter, plansShown } from "./market.ts";
import { nextJob, type WorksWith } from "./next.ts";
import type { Finder } from "./out.ts";
import type { Pick as Picked } from "./picks.ts";
import {
  type Drafts,
  noDrafts,
  type Pictures,
  pictureRefusals,
  pictureWords,
  whyNoPictures,
} from "./pictures.ts";
import { type Kept, noKept } from "./pictures-kept.ts";
import { modeChoices, modePick, type Program } from "./programs.ts";
import {
  isSameFolder,
  type Place,
  projectChoices,
  projectStarter,
  settleFolder,
  whyNot,
} from "./projects.ts";
import { busyAtHome, jobSettings } from "./settings.ts";
import { clean, type Snapshot } from "./source.ts";
import {
  type Began,
  changedDestination,
  type Hearing,
  type Held,
  liveTalk,
  type TalkClient,
  talkOnceReached,
} from "./talk.ts";
import { type Contact, contactBook, shortNames } from "./town.ts";
import { watch } from "./watch.ts";
import { findProgram, hatch } from "./welcome.ts";

/** How often a project that nobody needs any more is let go. */
const tidyMs = 20_000;
/** The engine gives a program ten seconds to say how it stands. */
const answersWithinMs = 12_000;
const nobodyYet = "There is no creature here to take it yet.";
const modelGone = "That model is unavailable. Choose another with Ctrl+K. Draft kept.";

/**
 * The folder a job works in, as its project's server may know it: from the project's own folder
 * where it lies inside that, and whole where it does not.
 */
function copyOf(root: string, works: string) {
  const [top, there] = [root, works].map((path) => path.replaceAll("\\", "/").replace(/\/+$/, ""));
  if (top === undefined || there === undefined) return undefined;
  const inside = there.toLowerCase().startsWith(`${top.toLowerCase()}/`);
  return inside ? there.slice(top.length + 1) : there;
}

export function liveDesk(
  first: Snapshot,
  drafts: Drafts = noDrafts,
  shelf: Kept = noKept,
  /** Finds his editors. Without it nothing of a job leaves the window. */
  finder?: Finder,
): Desk {
  const { talk, work, setup, projects: servers, kept = heldPicks() } = first;
  let snapshot = first;
  let cast: readonly Contact[] = [];
  let listed: JobsReport | undefined;
  let models: ModelsReport | undefined;
  let pickRevision = 0;
  /** Jobs he started here that the home does not list yet. */
  let started: readonly LiveJob[] = [];
  let open:
    | {
        readonly id: string;
        readonly reread: () => void;
        readonly notice: (words: string) => void;
        readonly waits: (held: Held) => void;
      }
    | undefined;
  /** Words he just sent from home with pictures, until the job they went to is opened. */
  const began = new Map<string, Began>();
  /**
   * What each job was last heard to hold of his words behind its work, by whichever stream said
   * so: the open conversation's, the home's, or a project's while it is followed. The engine tells
   * it only as it changes, so a job opened again starts from what is remembered here.
   */
  const waited = new Map<string, Held>();
  const nowWaits = (id: string, held: Held) => {
    if (held.queued.length) waited.set(id, held);
    else waited.delete(id);
  };
  const program = Promise.withResolvers<void>();
  const book = contactBook(talk && { creatures: () => creaturesWithConversations(talk) });
  const startIn = servers && setup && projectStarter(servers, setup);
  const next = nextJob(kept, first.last, {
    models: () => models,
    projects: () => listed?.projects ?? [],
    own: () => jobOf(creature()?.conversation),
  });
  const settings = jobSettings(
    jobOf,
    async ({ root }) => (root ? serverFor(root) : talk),
    (reference) => modelWords(models, reference).model,
  );
  let follow = () => {};
  /** The creatures that were at work when the list was last read. */
  let atWork: ReadonlySet<string> = new Set();

  const readJobs = onceMore(async () => {
    const read = await work?.jobs().catch(() => undefined);
    if (!read || isServedRefusal(read)) return;
    listed = read;
    started = started.filter(({ id }) => !read.jobs.some(({ session }) => session === id));
    // The first list of a reader's life says which conversations' kept pictures are still wanted.
    void shelf.sweep([...read.jobs.map(({ session }) => session), ...started.map(({ id }) => id)]);
  });
  const readModels = onceMore(async () => {
    const read = await work?.models().catch(() => undefined);
    if (!read || isServedRefusal(read)) return;
    models = read;
    if (somethingAnswers(read)) program.resolve();
  });

  function jobs(): LiveJob[] {
    return [...started, ...jobRows(listed ?? noJobs, snapshot.items, cast)];
  }

  function jobOf(id: string | undefined) {
    return jobs().find((job) => job.id === id);
  }

  /** The jobs whose servers are needed: those at work, and the open one. */
  function busyJobs() {
    return jobs().filter(({ working, id }) => working || id === open?.id);
  }

  function creature() {
    return cast.find(({ slug }) => slug === kept.now.creature) ?? cast[0];
  }

  function shortName(contact: Contact | undefined) {
    return contact && shortNames(cast.map(({ name }) => name))[cast.indexOf(contact)];
  }

  function programOf(model: string | undefined): Program | undefined {
    const agent = agentOf(models, model);
    return agent && { name: agent.label, modes: agent.modes ?? [] };
  }

  function worksWith(job: Job, facts: Parameters<Desk["words"]>[1]): WorksWith {
    const row = jobOf(job.id);
    return {
      model: settings.waitingFor(job.id) ?? facts?.model ?? row?.model,
      effort: facts?.effort ?? row?.effort,
      mode: facts?.mode ?? row?.mode,
    };
  }

  /** The pickers of what does the work: the program with its model, its effort and its mode. */
  function workPicks({ model, effort, mode }: WorksWith): Picked[] {
    if (!models) return [];
    const behind = programOf(model);
    const modes = behind && !behind.modes.length ? [] : [modePick(behind, mode)];
    return [modelPick(models, model), ...effortPick(models, model, effort), ...modes];
  }

  /** The models at work now, and the one the next job takes. */
  function inUse() {
    const all = [...busyJobs().map(({ model }) => model), next.worksWith().model];
    return modelsInUse(
      models,
      all.filter((model) => model !== undefined),
    );
  }

  function destination() {
    const contact = creature();
    const place = next.place();
    const { model, effort, mode } = next.worksWith();
    return {
      pickRevision,
      creature: contact?.key,
      conversation: contact?.conversation,
      root: place?.root,
      project: place?.project,
      model,
      effort,
      mode,
    };
  }

  function checkDestination(then: ReturnType<typeof destination>) {
    const now = destination();
    if (
      then.pickRevision !== now.pickRevision ||
      then.creature !== now.creature ||
      then.conversation !== now.conversation ||
      then.root !== now.root ||
      (then.project !== undefined && then.project !== now.project) ||
      (then.model !== undefined && then.model !== now.model) ||
      then.effort !== now.effort ||
      then.mode !== now.mode
    )
      return changedDestination;
    return canStart(models, now.model) ? undefined : modelGone;
  }

  async function modelToBeKnown() {
    const until = Date.now() + answersWithinMs;
    while (isAsking(models) && !canStart(models, next.worksWith().model) && Date.now() < until)
      await sleep(100);
  }

  async function serverFor(root: string): Promise<TalkClient> {
    if (!servers) throw new Error("No way to the projects");
    return (await servers.reach(root)).talk;
  }

  async function startAtHome(
    contact: Contact,
    text: string,
    sent: Pictures | undefined,
    held: ReturnType<typeof destination>,
  ): Promise<LiveJob | string> {
    const job = jobOf(contact.conversation);
    if (!talk || !job) return nobodyYet;
    const blocked = settings.beforeSend(job.id);
    if (blocked) return blocked;
    const { promptWith } = talk;
    const images = sent?.images ?? [];
    if (images.length && !promptWith) return pictureRefusals.nowhere;
    const { model, effort, mode } = held;
    if (job.working && model && model !== job.model) return busyAtHome;
    const wanted = [
      ["agent", model, job.model],
      ["effort", effort, job.effort],
      ["asks", mode, job.mode],
    ] as const;
    for (const [picker, want, has] of wanted) {
      const refused =
        want && want !== has ? await settings.change(job, picker, want, "refuse") : undefined;
      if (refused) return refused;
    }
    const change = checkDestination(held);
    if (change) return change;
    const unconfirmed = "Delivery unconfirmed. Check the conversation before sending again.";
    try {
      const { outcome, images: named } =
        sent && images.length && promptWith
          ? await promptWith(job.id, text, images)
          : { outcome: await talk.prompt(job.id, text, "queue"), images: [] };
      if (outcome === "missing") return "That conversation no longer exists. Nothing sent.";
      // The drafts stay until the conversation, once open, has each picture kept.
      if (sent?.images.length)
        began.set(job.id, { text, queued: outcome === "queued", drafts: sent, named });
      return job;
    } catch (error) {
      return (images.length ? whyNoPictures(error) : undefined) ?? unconfirmed;
    }
  }

  async function startInProject(
    contact: Contact,
    text: string,
    sent: Pictures | undefined,
    held: ReturnType<typeof destination>,
  ): Promise<LiveJob | string> {
    const { model, effort, mode } = held;
    const images = sent?.images ?? [];
    try {
      const at = await settled(contact);
      if (!startIn || !at) return "There is no project here to work in.";
      const change = checkDestination(held);
      if (change) return change;
      const id = await startIn(contact, at, text, { model, effort, mode }, images);
      // A project's answer names no picture: the conversation does, once it is open.
      if (sent?.images.length) began.set(id, { text, queued: false, drafts: sent, named: [] });
      const job: LiveJob = {
        ...{ id, creature: contact.key, name: contact.name },
        short: shortName(contact) ?? contact.name,
        // Pictures alone name the job until the engine does.
        title: titleFrom(text) || pictureWords(images.length),
        ...{ project: at.name, root: at.root, model, effort, mode },
        ...{ state: "working", working: true, asks: 0, at: Date.now() },
      };
      started = [job, ...started.filter((one) => one.id !== id)];
      follow();
      return job;
    } catch (error) {
      return whyNot(error, "That project did not answer. Sending it again starts it only once.");
    }
  }

  /** The project of the next job. A folder the window was opened with becomes one with its first. */
  async function settled(contact: Contact): Promise<Place | undefined> {
    const at = next.place();
    if (!at) return undefined;
    const { project, name, root } = at;
    return project ? { project, name, root } : settle(root, contact);
  }

  async function settle(root: string, contact: Contact): Promise<Place | undefined> {
    if (!servers || !setup) return undefined;
    const at = await settleFolder(root, contact, servers, setup);
    next.became(root, at);
    return at;
  }

  return {
    snapshot: () => ({ ...snapshot, items: standingNow(snapshot.items, jobs()) }),
    async people() {
      const [people] = await Promise.all([book.read(), listed ? undefined : readJobs()]);
      cast = talk ? people : [];
      return cast;
    },
    jobs,
    open(job, turn, emit, hearing, facts) {
      const row = jobOf(job.id);
      const contact = cast.find(({ key }) => key === job.creature);
      if (!talk || !row || !contact) throw new Error("This job has no conversation here");
      let started = began.get(job.id);
      began.delete(job.id);
      const begin = (client: TalkClient, gone: () => void) => {
        // What it began with is handed on once: a conversation opened again has it from the engine.
        const first = started;
        started = undefined;
        return liveTalk(
          client,
          { ...contact, name: job.short },
          job.id,
          turn,
          emit,
          hearing,
          facts,
          {
            workingSince() {
              const now = jobOf(job.id);
              return now?.working ? now.at : undefined;
            },
            modelName: (model) => modelWords(models, model).model,
            gone,
            drafts,
            kept: shelf,
            began: first,
            program: (model) => programOf(model ?? jobOf(job.id)?.model) !== undefined,
            pickRevision: () => pickRevision,
            beforeSend: (model) =>
              settings.beforeSend(job.id) ??
              (model && agentOf(models, model) && !isOffered(models, model)
                ? modelGone
                : undefined),
            waited: waited.get(job.id),
            waits: (held) => nowWaits(job.id, held),
          },
        );
      };
      const silent = row.root
        ? `${row.project} does not answer just now. Its jobs are as they were last read.`
        : "Conversation unavailable.";
      const why = (error: unknown) => whyNot(error, silent);
      const { root } = row;
      const reach = async () => (root ? serverFor(root) : talk);
      const here = talkOnceReached(reach, job.short, turn, emit, begin, why);
      const entry = {
        id: job.id,
        reread: () => here.reread?.(),
        notice: (words: string) => emit(["notice", turn, clean(words, 400)].join("\t")),
        waits: (held: Held) => here.waits?.(held),
      };
      open = entry;
      follow();
      return {
        ...here,
        dispose() {
          here.dispose();
          if (open !== entry) return;
          open = undefined;
          follow();
        },
      };
    },
    words(job, facts) {
      const { model } = worksWith(job, facts);
      const branch = jobOf(job.id)?.branch ?? "";
      // What works it now, not a model that waits for the work at hand to be over.
      const program = programOf(facts?.model ?? jobOf(job.id)?.model) !== undefined;
      const names = model ? modelWords(models, model) : { agent: "", model: "" };
      return { branch, ...names, program };
    },
    outside(job) {
      // A job in a project works in a folder of his: the project's own, or a copy of it made for
      // the job. A creature's own conversation stays at home, and has none to open.
      const folder = () => {
        const row = jobOf(job.id);
        return row?.root ? (row.directory ?? row.root) : undefined;
      };
      return {
        has: finder !== undefined && folder() !== undefined,
        name: job.project,
        folder: async () => folder(),
        editors: async () => (await finder?.find()) ?? [],
        last: () => kept.now.editor,
        used: (editor) => kept.keep({ ...kept.now, editor }),
      };
    },
    files(job) {
      // A job's files are its project's, listed by the project's own server; with no job they
      // are those of the project chosen for the next one. A creature's own conversation at
      // home, and a folder that is no project yet, have none.
      const row = job ? jobOf(job.id) : undefined;
      const place = job ? undefined : next.place();
      const root = job ? row?.root : place?.project ? place.root : undefined;
      if (!root || !servers) return undefined;
      const works = row?.directory;
      const copy = works && !isSameFolder(works, root) ? copyOf(root, works) : undefined;
      return {
        key: `${root}\n${copy ?? ""}`,
        read: async (folder) => (await servers.reach(root)).client.tree(folder),
        copy,
      };
    },
    picks(job, facts) {
      if (job) return workPicks(worksWith(job, facts));
      const name = shortName(creature());
      const home: Picked[] = [
        { id: "project", words: next.place()?.name ?? "No project", free: true },
      ];
      if (name) home.push({ id: "creature", words: name, free: cast.length > 1 });
      return [...home, ...workPicks(next.worksWith())];
    },
    async choices(job, picker, facts) {
      const now = job ? worksWith(job, facts) : next.worksWith();
      switch (picker) {
        case "project":
          return projectChoices(next.places(), next.place());
        case "creature":
          return cast.map(({ key, name }) => ({ id: key, name, chosen: key === creature()?.key }));
        case "agent": {
          const active = job
            ? (facts?.model ?? jobOf(job.id)?.model)
            : next.place()
              ? undefined
              : jobOf(creature()?.conversation)?.model;
          return modelChoices(models, now.model, active);
        }
        case "effort":
          return effortChoices(models, now.model, now.effort);
        case "asks":
          return modeChoices(programOf(now.model), now.mode);
      }
    },
    async take(job, picker, id) {
      if (picker === "agent" && !isOffered(models, id)) return modelGone;
      pickRevision++;
      if (job) {
        const row = jobOf(job.id);
        return row ? settings.change(row, picker, id) : "This job is no longer here.";
      }
      if (picker === "project") {
        if (id !== kept.named) next.goTo(id || null);
      } else if (picker === "creature")
        kept.keep({ ...kept.now, creature: cast.find(({ key }) => key === id)?.slug });
      else next.take(picker, id);
      return undefined;
    },
    async start(text, paths = []) {
      const contact = creature();
      if (!contact) return nobodyYet;
      const whenSent = destination();
      const pictures = paths.length ? await drafts.read(paths) : undefined;
      if (typeof pictures === "string") return pictures;
      await modelToBeKnown();
      const change = checkDestination(whenSent);
      if (change) return change;
      const held = destination();
      return held.root
        ? startInProject(contact, text, pictures, held)
        : startAtHome(contact, text, pictures, held);
    },
    async folder(path) {
      pickRevision++;
      const contact = creature();
      if (!contact) return "There is no creature here to work in it yet.";
      try {
        await settle(path, contact);
        return undefined;
      } catch (error) {
        return whyNot(error, `${folderName(path)} did not open.`);
      }
    },
    plans: () => plansShown(agentsIn(models), inUse(), Date.now()),
    async begin(gates) {
      if (!setup) return;
      if (!cast.length) await hatch(gates, setup);
      const look = () => readModels().then(() => models);
      await findProgram(gates, look, program.promise);
    },
    watch(changed, lost, hearing) {
      const heard = ear(hearing);
      let left = false;
      const hear = (event: Parameters<typeof heard>[1]) => {
        if (event.type === "queue.changed") {
          // The open conversation hears it on its own stream too, sooner or later: it takes
          // what is news to it, and says itself what it then holds.
          const held = { queued: event.payload.queued, at: event.id };
          if (event.sessionId === open?.id) open.waits(held);
          else nowWaits(event.sessionId, held);
        }
        if (!isHeard(event) || event.sessionId === open?.id) return;
        const job = jobOf(event.sessionId);
        if (job) heard({ key: job.creature, plan: candidateOf(job.model ?? "")?.provider }, event);
      };
      const streams = servers && follower(servers, hear);
      const rootsOf = (rows: readonly LiveJob[]) => rows.flatMap(({ root }) => root ?? []);
      follow = () => {
        // The open one hears for itself.
        const others = busyJobs().filter(({ id }) => id !== open?.id);
        if (!left) streams?.update(new Set(rootsOf(others)));
      };

      async function jobsChanged() {
        const before = jobOf(open?.id);
        await readJobs();
        if (left) return;
        const now = jobOf(open?.id);
        // A helper's request, and work that began or ended elsewhere, are told by the list alone.
        if (now?.asks || before?.asks || now?.working !== before?.working) open?.reread();
        follow();
        tellWork(hearing);
        tellMarket(hearing);
        changed();
        await settings.giveWaiting((id, refused) => {
          if (left || open?.id !== id) return;
          open.reread();
          if (refused) open.notice(refused);
          changed();
        });
      }
      async function rosterChanged() {
        if (!talk) return;
        const people = await book.read(true).catch(() => undefined);
        if (left || !people || isDeepStrictEqual(cast, people)) return;
        cast = people;
        changed(true);
      }
      async function modelsChanged() {
        await readModels();
        if (left) return;
        tellMarket(hearing);
        changed();
      }

      const tidy = setInterval(() => {
        const chosen = next.place()?.root;
        servers?.keep(new Set([...rootsOf(busyJobs()), ...(chosen ? [chosen] : [])]));
      }, tidyMs);
      const stop = watch(
        snapshot,
        (read) => {
          const moved = itemsDiffer(snapshot.items, read.items);
          snapshot = read;
          if (moved) changed();
        },
        lost,
        (roster) => {
          if (roster) void rosterChanged();
          else changed();
        },
        (event) => {
          hear(event);
          if (event.type === "jobs.changed") void jobsChanged();
          if (event.type === "models.changed") void modelsChanged();
        },
        () => {
          void rosterChanged();
          void jobsChanged();
          void modelsChanged();
        },
      );
      return () => {
        left = true;
        clearInterval(tidy);
        streams?.stop();
        stop();
      };
    },
  };

  function tellMarket(hearing: Hearing) {
    const before = hearing.market ?? emptyMarket;
    const after = marketAfter(before, agentsIn(models), inUse(), Date.now());
    if (isDeepStrictEqual(after, before)) return;
    hearing.market = after;
    hearing.wake();
  }

  /** Who is at work by the list: one whose turn began unheard, or whose helpers are still out. */
  function tellWork(hearing: Hearing) {
    const working = new Set(jobs().flatMap((job) => (job.working ? [job.creature] : [])));
    for (const key of working) hearing.begun(key);
    for (const key of atWork) if (!working.has(key)) hearing.ended(key);
    atWork = working;
  }
}

/** The creatures as listed. One that nobody has spoken with gets its conversation when read. */
async function creaturesWithConversations(talk: TalkClient) {
  const all = await talk.creatures();
  if (isServedRefusal(all)) return all;
  return Promise.all(
    all.map(async (one) => {
      const detail = one.conversation
        ? undefined
        : await talk.creature(one.slug).catch(() => undefined);
      if (!detail || isServedRefusal(detail)) return one;
      return { ...one, conversation: detail.conversation };
    }),
  );
}

/** Runs one at a time; asked for again meanwhile, it runs once more, so nobody gets an old answer. */
function onceMore(run: () => Promise<void>) {
  let running: Promise<void> | undefined;
  let next: Promise<void> | undefined;
  const begin = () => {
    running = run().finally(() => {
      running = undefined;
    });
    return running;
  };
  return () => {
    if (!running) return begin();
    next ??= running.then(() => {
      next = undefined;
      return begin();
    });
    return next;
  };
}

/** What a job just started is called until the engine lists it. */
function titleFrom(text: string) {
  const line = text.trim().split(/\r?\n/)[0] ?? "";
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}
