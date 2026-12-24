// What the town's market shows, worked out from what the agent programs last said of their plans.
// Nothing here asks a program anything: a reading comes with a reply or when the engine passes one on.
import type { OutsideAgentReport, PlanWindow } from "@keywork-app/protocol";
import {
  jarsPerStall,
  type MarketNow,
  type Sale,
  type StallSpec,
  saleMs,
  stallNames,
  supplyMs,
} from "../../habitat/src/block/index.ts";
import { isBeingAsked } from "./first.ts";
import type { Plan } from "./picks.ts";

/** An agent program and its plan, as the engine reports it. */
export type PlanReport = Pick<OutsideAgentReport, "id" | "label" | "standing" | "detail" | "plan">;

/** A reply a plan paid for, and the creature it went to. */
export interface PlanUse {
  readonly plan: string;
  readonly creature: string;
  readonly at: number;
}

export interface PlanStanding {
  readonly id: string;
  readonly name: string;
  readonly limit?: PlanWindow | undefined;
  readonly left: number;
  readonly readAt: number;
  readonly open: boolean;
}

/** What a market remembers from one reading to the next, so that it can tell a plan starting again. */
export interface MarketMemory {
  readonly standings: readonly PlanStanding[];
  readonly uses: readonly PlanUse[];
  readonly supply?:
    | { readonly plan: string; readonly from: number; readonly sent: number }
    | undefined;
}

export const emptyMarket: MarketMemory = { standings: [], uses: [] };

/** The sample town's market: one plan about half used, one nearly used up. */
export function sampleMarket(now: number): MarketMemory {
  const plan = (id: string, label: string, usedPercent: number, resetsIn: number): PlanReport => ({
    id,
    label,
    standing: "ready",
    plan: {
      windows: [
        { id, label: "Weekly", usedPercent, resetsAt: new Date(now + resetsIn).toISOString() },
      ],
      readAt: new Date(now).toISOString(),
    },
  });
  const day = 86_400_000;
  return marketAfter(
    emptyMarket,
    [plan("claude", "Claude", 59, 2 * day), plan("codex", "ChatGPT", 85, 4 * day)],
    [],
    now,
  );
}

/** From this age on, a stall says how old its reading is. */
const agedAfterMs = 60 * 60_000;

/** A limit falls by a point or two as its window slides; only more than that is a new start. */
const startedAgainFrom = 5;

/**
 * The limit that ends first for the work at hand. A limit on one model counts only while that
 * model is in use, and one whose window has ended since it was read says nothing any more.
 */
export function tightestLimit(
  limits: readonly PlanWindow[],
  modelsInUse: readonly string[],
  now: number,
): PlanWindow | undefined {
  const counted = limits.filter(
    ({ model, usedPercent }) =>
      Number.isFinite(usedPercent) && (model === undefined || modelsInUse.includes(model)),
  );
  const running = counted.filter((limit) => !endedBy(limit, now));
  return (running.length ? running : counted).reduce<PlanWindow | undefined>(
    (tightest, limit) =>
      tightest === undefined || limit.usedPercent > tightest.usedPercent ? limit : tightest,
    undefined,
  );
}

/** The same readings for the title bar: the limit that ends first, and behind it every one. */
export function plansShown(
  reports: readonly PlanReport[],
  modelsInUse: readonly string[],
  now: number,
): Plan[] {
  return reports.flatMap((report) => {
    const { label, plan } = report;
    const standing = standingOf(report, modelsInUse, now);
    if (!plan || !standing?.limit) return [];
    const { limit, readAt } = standing;
    return [
      {
        name: label,
        percent: limit.usedPercent,
        resets: capital(startsAgain(limit, now, whenWords)),
        read: readWords(readAt, now),
        limits: plan.windows
          .filter(({ usedPercent }) => Number.isFinite(usedPercent))
          .map((one) => ({
            label: limitName(one),
            percent: one.usedPercent,
            resets: capital(startsAgain(one, now, whenWords)),
          })),
      },
    ];
  });
}

export function marketAfter(
  memory: MarketMemory,
  reports: readonly PlanReport[],
  modelsInUse: readonly string[],
  now: number,
): MarketMemory {
  const standings = reports.flatMap((report) => {
    const standing = standingOf(report, modelsInUse, now);
    return standing ? [standing] : [];
  });
  const started = standings.find((standing) => {
    const before = memory.standings.find(({ id }) => id === standing.id);
    return before !== undefined && startedAgain(before, standing);
  });
  const before = memory.standings.find(({ id }) => id === started?.id);
  return {
    standings,
    uses: memory.uses,
    supply:
      started && before
        ? { plan: started.id, from: jarsFor(before.left), sent: now }
        : memory.supply,
  };
}

export function marketAfterUse(memory: MarketMemory, use: PlanUse): MarketMemory {
  return {
    ...memory,
    uses: [...memory.uses.filter(({ at }) => use.at < at + saleMs), use],
  };
}

/**
 * The market to draw. `still` leaves out everything that moves, for a keeper who asked for less
 * motion: the shelves then stand at their reading at once.
 */
export function marketNow(
  memory: MarketMemory,
  now: number,
  {
    still = false,
    when = whenWords,
  }: { still?: boolean; when?: (at: number, now: number) => string } = {},
): MarketNow | undefined {
  const shown = memory.standings.slice(0, stallNames.length);
  if (shown.length === 0) return undefined;
  const stalls = shown.map((standing) => stallOf(standing, now, when));
  if (still) return { stalls };
  const stallOfPlan = (plan: string): number => shown.findIndex(({ id }) => id === plan);
  const sales = memory.uses.flatMap(({ plan, creature, at }): Sale[] => {
    const stall = stallOfPlan(plan);
    return stall >= 0 && now < at + saleMs ? [{ stall, to: creature, sent: at }] : [];
  });
  const { supply } = memory;
  const stall = supply ? stallOfPlan(supply.plan) : -1;
  const running = supply && stall >= 0 && now < supply.sent + supplyMs(jarsPerStall);
  return {
    stalls,
    sales,
    ...(running ? { supply: { stall, from: supply.from, sent: supply.sent } } : {}),
  };
}

/**
 * Which of the title bar's plans each stall sells for, in the order the stalls stand. A stall whose
 * plan has said nothing yet has none.
 */
export function plansOfStalls({ standings }: MarketMemory): (number | undefined)[] {
  let next = 0;
  return standings.slice(0, stallNames.length).map(({ limit }) => (limit ? next++ : undefined));
}

/** Something is always on the shelf while anything is left, and a full shelf means a full plan. */
export function jarsFor(left: number): number {
  if (left <= 0) return 0;
  return Math.min(jarsPerStall, Math.max(1, Math.floor((left / 100) * jarsPerStall + 0.5)));
}

function standingOf(
  report: PlanReport,
  modelsInUse: readonly string[],
  now: number,
): PlanStanding | undefined {
  const { id, label, standing, plan } = report;
  // A program that is not here, or was never signed in to, is no part of this stead. Which it is
  // shows with its first answer.
  if (isBeingAsked(report) && plan === undefined) return undefined;
  if (standing === "missing" || (standing === "signed-out" && plan === undefined)) return undefined;
  const limit = tightestLimit(plan?.windows ?? [], modelsInUse, now);
  return {
    id,
    name: label,
    limit,
    left: limit ? 100 - Math.min(100, Math.max(0, limit.usedPercent)) : 0,
    readAt: Date.parse(plan?.readAt ?? ""),
    open: standing !== "signed-out" && limit !== undefined,
  };
}

function startedAgain(before: PlanStanding, after: PlanStanding): boolean {
  return (
    before.open &&
    after.open &&
    before.limit?.id === after.limit?.id &&
    after.left - before.left >= startedAgainFrom &&
    jarsFor(after.left) > jarsFor(before.left)
  );
}

function stallOf(
  { name, limit, left, readAt, open }: PlanStanding,
  now: number,
  when: (at: number, now: number) => string,
): StallSpec {
  const jars = jarsFor(left);
  if (!limit) return { name, jars: 0, standing: "closed", line: `${name} · no reading yet` };
  if (!open) return { name, jars, standing: "closed", line: `${name} · signed out` };
  const words = [
    name,
    jars === 0
      ? "used up"
      : `${Math.max(1, Math.round(left))}% left · ${uncapital(limitName(limit))}`,
    startsAgain(limit, now, when),
    readWords(readAt, now),
  ].filter(Boolean);
  return { name, jars, standing: jars === 0 ? "out" : "open", line: words.join(" · ") };
}

function startsAgain(
  limit: PlanWindow,
  now: number,
  when: (at: number, now: number) => string,
): string {
  const resets = Date.parse(limit.resetsAt ?? "");
  if (Number.isNaN(resets)) return "";
  if (endedBy(limit, now)) return "started again since, not read yet";
  return `starts again ${when(resets, now)}`;
}

/** What a limit is called. One that belongs to a single model says which: two may share a label. */
function limitName({ label, model }: PlanWindow): string {
  return model === undefined || label.includes(model) ? label : `${label}, ${model}`;
}

function uncapital(words: string): string {
  return words.charAt(0).toLowerCase() + words.slice(1);
}

function capital(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function readWords(readAt: number, now: number): string {
  return now - readAt >= agedAfterMs ? `read ${ageWords(now - readAt)} ago` : "";
}

function endedBy({ resetsAt }: PlanWindow, now: number): boolean {
  return Date.parse(resetsAt ?? "") <= now;
}

function ageWords(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return hours === 1 ? "an hour" : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "a day" : `${days} days`;
}

function whenWords(at: number, now: number): string {
  const then = new Date(at);
  const time = then.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (then.toDateString() === new Date(now).toDateString()) return `at ${time}`;
  const week = at - now < 6 * 86_400_000;
  const day = then.toLocaleDateString(
    undefined,
    week ? { weekday: "long" } : { day: "numeric", month: "long" },
  );
  return `${day} at ${time}`;
}
