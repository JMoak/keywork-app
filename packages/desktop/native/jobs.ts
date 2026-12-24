// The jobs the window lists: which project and creature each belongs to, how it stands, where it
// goes in the rail and on the home page, and the words for its age. The window draws the rows in
// the order they come and never works out a heading, an age or a match of its own.
import { createHash } from "node:crypto";
import { clean } from "./source.ts";

export type JobState =
  | "working"
  | "needs-you"
  | "delivered"
  | "replied"
  | "stopped"
  | "paused"
  | "idle";

export interface Job {
  /** The conversation the work happens in; it never leaves the reader. */
  readonly id: string;
  readonly title: string;
  readonly project: string;
  /** The creature's opaque key, as the town names it, and the names it goes by. */
  readonly creature: string;
  readonly name: string;
  readonly short: string;
  readonly state: JobState;
  /** Whether it is at work, whatever it waits for; its state says so when this does not. */
  readonly working?: boolean | undefined;
  /** Whether nobody has said a word in it yet: the window lists no such job. */
  readonly unspoken?: boolean | undefined;
  /** When it came to stand this way. */
  readonly at: number;
}

/** What the window is looking at, which decides the rows it is sent. */
export interface JobView {
  readonly now: number;
  /** What he typed to find a job; empty shows them all. */
  readonly find?: string;
  /** The open job keeps the heading it had when he opened it, so its row stays under his eyes. */
  readonly open?: { readonly id: string; readonly asked: boolean } | undefined;
  /** When he last had each job open. */
  readonly seen?: ReadonlyMap<string, number> | undefined;
}

const jobLimit = 500;
/** How many fields one job holds on a `jobs` line. */
export const jobFields = 12;
const needsYou = "Needs you";
/** Where the work of a creature's own conversation is: with it, in no project. */
export const atHome = "At home";

/** Home's three lists: a heading, and what stands under it when there is nothing. */
export const homeLists = [
  [needsYou, "Nothing needs you."],
  ["Working", "Nobody is at work."],
  ["Delivered today", "Nothing delivered yet today."],
] as const;

export function listsFrame() {
  return ["lists", ...homeLists.flat()].join("\t");
}

/** The opaque name a job goes by in the window. */
export function jobKey(id: string) {
  return createHash("sha256").update(id).digest("hex");
}

export function jobsFrame(revision: number, all: readonly Job[], view: JobView) {
  const listed = all.filter(({ unspoken }) => !unspoken).slice(0, jobLimit);
  const rows = railOrder(found(listed, view.find ?? ""), view);
  const places = homePlaces(listed, view);
  const empty = rows.length ? "" : listed.length ? "No job matches." : "No jobs yet.";
  return [
    "jobs",
    revision,
    listed.length,
    empty,
    rows.length,
    ...rows.flatMap(({ job, group }) => {
      const age = ageWords(job.at, view.now);
      const where = [clean(job.project, 120), age].filter(Boolean).join(" · ");
      const [list, place] = places.get(job.id) ?? [0, 0];
      return [
        jobKey(job.id),
        clean(job.project, 120),
        clean(job.title, 400),
        job.creature,
        clean(job.short, 130),
        job.state,
        group === needsYou ? where : age,
        group === needsYou ? 1 : 0,
        clean(group, 120),
        list,
        place,
        where,
      ];
    }),
  ].join("\t");
}

/** What needs him first, then each project by its newest activity, its jobs newest first. */
function railOrder(jobs: readonly Job[], view: JobView) {
  const newest = [...jobs].sort((a, b) => b.at - a.at);
  const waits = (job: Job) => (view.open?.id === job.id ? view.open.asked : wantsHim(job, view));
  const projects = [...new Set(newest.filter((job) => !waits(job)).map((job) => job.project))];
  return [
    ...askingFirst(newest.filter(waits)).map((job) => ({ job, group: needsYou })),
    ...projects.flatMap((project) =>
      newest
        .filter((job) => !waits(job) && job.project === project)
        .map((job) => ({ job, group: project })),
    ),
  ];
}

/** Which of home's lists holds each job (1 to 3) and its place there. */
function homePlaces(jobs: readonly Job[], view: JobView) {
  const places = new Map<string, readonly [list: number, place: number]>();
  const newest = [...jobs].sort((a, b) => b.at - a.at);
  const held = [
    askingFirst(newest.filter((job) => wantsHim(job, view))),
    newest.filter((job) => job.state === "working"),
    newest.filter(
      (job) => (job.state === "delivered" || job.state === "replied") && sameDay(job.at, view.now),
    ),
  ];
  for (const [list, holds] of held.entries())
    for (const [place, job] of holds.entries()) places.set(job.id, [list + 1, place]);
  return places;
}

/**
 * Whether a job waits for him: it asked something, or it stopped today before it was done and he
 * has not looked at it since.
 */
export function wantsHim({ id, state, at }: Job, { now, seen }: Pick<JobView, "now" | "seen">) {
  if (state === "needs-you") return true;
  return state === "stopped" && sameDay(at, now) && at > (seen?.get(id) ?? 0);
}

function askingFirst(jobs: readonly Job[]) {
  const asks = ({ state }: Job) => (state === "needs-you" ? 0 : 1);
  return [...jobs].sort((a, b) => asks(a) - asks(b));
}

/**
 * The jobs that match what he typed: every word in the title, the creature's name or the project.
 * A project's whole name means that project, which is what its sign in the town asks for.
 */
export function found(jobs: readonly Job[], typed: string): readonly Job[] {
  const query = typed.trim().toLocaleLowerCase();
  if (!query) return jobs;
  const exact = jobs.filter((job) => job.project.toLocaleLowerCase() === query);
  if (exact.length) return exact;
  const words = query.split(/\s+/u);
  return jobs.filter((job) => {
    const text = `${job.title}\n${job.name}\n${job.project}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Work of the last hours still counts as today's just after midnight. */
const lateNight = 8 * 3_600_000;

function sameDay(at: number, now: number) {
  return now - at < lateNight || new Date(at).toDateString() === new Date(now).toDateString();
}

export function ageWords(at: number, now: number) {
  if (!Number.isFinite(at) || at <= 0) return "";
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (sameDay(at, now)) return `${Math.floor(minutes / 60)} h`;
  const day = new Date(at);
  const today = new Date(now);
  const midnight = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((midnight(today) - midnight(day)) / 86_400_000);
  if (days <= 1) return "yesterday";
  if (days < 7) return day.toLocaleDateString("en-GB", { weekday: "long" });
  return day.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(day.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}

/**
 * The signs under the street: one for each run of neighbouring lots whose creatures work on the
 * same project. `street` holds the town's residents from left to right, by their place in `keys`.
 * The one lit is the open job's project, or at home the project a new job would be in.
 */
export function signsFrame(
  revision: number,
  street: readonly number[],
  keys: readonly string[],
  jobs: readonly Job[],
  { open, project: chosen }: { open?: string | undefined; project?: string | undefined } = {},
) {
  const current = jobs.find((job) => job.id === open);
  const here = current?.project ?? chosen;
  const newest = [...jobs].sort((a, b) => b.at - a.at);
  const projectOf = (key: string | undefined) =>
    current?.creature === key
      ? current?.project
      : newest.find((job) => job.creature === key)?.project;
  const signOf = (project: string | undefined) => (project === atHome ? undefined : project);
  const signs: { project: string; lots: number[] }[] = [];
  let last: string | undefined;
  for (const lot of street) {
    const project = signOf(projectOf(keys[lot]));
    const sign = signs.at(-1);
    if (project && project === last && sign) sign.lots.push(lot);
    else if (project) signs.push({ project, lots: [lot] });
    last = project;
  }
  return [
    "signs",
    revision,
    signs.length,
    ...signs.flatMap(({ project, lots }) => [
      clean(project, 60),
      jobs.filter((job) => job.project === project).length,
      here === project ? 1 : 0,
      lots.join(","),
    ]),
  ].join("\t");
}
