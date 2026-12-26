// The jobs as the engine lists them, made into the window's rows: how each stands, where it is and
// what it works with. The home's feed says how work that is over came out.
import type { FeedItem, JobsReport, Job as ListedJob } from "@keywork-app/protocol";
import { atHome, type Job, type JobState } from "./jobs.ts";
import { type Contact, shortNames } from "./town.ts";

export interface LiveJob extends Job {
  /** The folder of the project whose server holds it; undefined when the home does. */
  readonly root?: string | undefined;
  /** The folder the job itself works in: the project's, or a copy of it made for the job. */
  readonly directory?: string | undefined;
  readonly branch?: string | undefined;
  readonly model?: string | undefined;
  readonly effort?: string | undefined;
  readonly mode?: string | undefined;
  /** How many requests stand in it, those of its helpers too. */
  readonly asks: number;
  readonly working: boolean;
}

export const noJobs: JobsReport = { jobs: [], projects: [] };

export function jobRows(
  { jobs, projects }: JobsReport,
  items: readonly FeedItem[],
  cast: readonly Contact[],
): LiveJob[] {
  const shorts = shortNames(cast.map(({ name }) => name));
  const people = new Map(cast.map((contact, index) => [contact.slug, { contact, index }]));
  const places = new Map(projects.map((project) => [project.project, project]));
  const told = new Map(items.map((item) => [item.session, item]));
  return jobs.flatMap((job) => {
    const who = people.get(job.creature ?? "");
    const place = job.project === null ? undefined : places.get(job.project);
    // Without a creature it has nobody to stand for it, and without a folder no server to ask.
    if (!who || (job.project !== null && !place)) return [];
    const { name, key } = who.contact;
    const short = shorts[who.index] ?? name;
    const item = told.get(job.session);
    const state = standing(job, item);
    return [
      {
        ...{ id: job.session, creature: key, name, short, state },
        title: titleOf(job, item, short),
        project: place?.name ?? atHome,
        root: place?.root,
        directory: job.directory || undefined,
        at: Date.parse(item?.state === state ? item.stateAt : job.lastActivityAt) || 0,
        branch: job.branch,
        model: job.model && `${job.model.provider}/${job.model.model}`,
        effort: job.effort,
        mode: job.mode,
        asks: job.waiting.asks,
        working: job.working,
        unspoken: state === "idle" && !item && isUnspoken(job),
      },
    ];
  });
}

/** The feed calls a job settled with its reply, also while helpers it sent off are still at work. */
export function standingNow(items: readonly FeedItem[], jobs: readonly LiveJob[]): FeedItem[] {
  const atWork = new Set(jobs.flatMap(({ id, working }) => (working ? [id] : [])));
  return items.map((item) =>
    item.state !== "needs-you" && item.session && atWork.has(item.session)
      ? { ...item, state: "working" }
      : item,
  );
}

function standing(job: ListedJob, item: FeedItem | undefined): JobState {
  if (job.waiting.asks > 0) return "needs-you";
  if (job.working) return "working";
  if (item?.state === "working") return hasJustTurned(job, item) ? "working" : "idle";
  if (!item) return "idle";
  return item.state === "earned" ? "delivered" : item.state;
}

/** The feed and the list tell of a turn's first and last moment a little apart. */
function hasJustTurned({ lastActivityAt }: ListedJob, { stateAt, changedAt }: FeedItem) {
  const now = Date.now();
  return [lastActivityAt, stateAt, changedAt].some((at) => Math.abs(now - Date.parse(at)) < 5_000);
}

/** Every creature has a conversation from the start. It is no job of his until a word is said in it. */
function isUnspoken({ kind, title }: ListedJob) {
  return kind === "conversation" && ["", "(untitled session)"].includes(title);
}

/** A creature's own conversation goes by what the feed says of it, for the engine calls it by name. */
function titleOf(job: ListedJob, item: FeedItem | undefined, short: string) {
  if (job.kind === "conversation") return item?.title || `Conversation with ${short}`;
  return job.title || item?.title || "Untitled";
}
