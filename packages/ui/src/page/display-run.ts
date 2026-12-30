import {
  isTemperament,
  type ToolRun,
  type TranscriptEntry,
  temperamentWords,
} from "@keywork-app/client";

export interface DisplayRun {
  readonly head: number;
  readonly runs: readonly ToolRun[];
}

export const displayTools = ["show", "arrange", "withdraw", "shown"] as const;

export type DisplayTool = (typeof displayTools)[number];

export function displayRuns(entries: readonly TranscriptEntry[]): ReadonlyMap<number, DisplayRun> {
  const byRow = new Map<number, DisplayRun>();
  let head = 0;
  while (head < entries.length) {
    const runs = rowsRunningFrom(entries, head);
    if (runs.length >= fewestInARun || runs.some(namesATemperament)) {
      for (let row = head; row < head + runs.length; row += 1) byRow.set(row, { head, runs });
    }
    head += Math.max(1, runs.length);
  }
  return byRow;
}

export function displayRunLine(runs: readonly ToolRun[]): string {
  const done = runs.filter((run) => run.phase === "done");
  const told = displayTools
    .filter((tool) => done.some((run) => run.name === tool))
    .toSorted((one, other) => firstOf(done, one) - firstOf(done, other))
    .flatMap((tool) => words[tool](done.filter((run) => run.name === tool)));
  const fell = runs.filter((run) => run.phase === "failed" || run.phase === "refused").length;
  const skipped = runs.filter((run) => run.phase === "skipped").length;
  const clauses = [
    ...told,
    ...(fell === 0 ? [] : [`${fell} did not go through`]),
    ...(skipped === 0 ? [] : [`${skipped} skipped`]),
  ];
  return clauses.length === 0 ? settingOutLine : clauses.join(" · ");
}

export const settingOutLine = "setting things out";

const fewestInARun = 2;

export const keptItsTemperament = "kept its temperament";

const words: Readonly<Record<DisplayTool, (done: readonly ToolRun[]) => string[]>> = {
  show: (done) => [
    `set out ${counted(sum(done.map(thingsSetOut)))}${done.every(saysOutside) ? " outside" : ""}`,
  ],
  arrange: (done) => [
    ...(done.some((run) => !namesATemperament(run)) ? ["arranged them"] : []),
    ...mannerWords(done.filter(namesATemperament)),
  ],
  withdraw: (done) => [`took ${done.length} back`],
  shown: () => ["looked over what is out"],
};

function namesATemperament(run: ToolRun): boolean {
  return /"temperament":/.test(run.args);
}

function mannerWords(asked: readonly ToolRun[]): string[] {
  if (asked.length === 0) return [];
  return [asked.map(mannerTaken).findLast((taken) => taken !== undefined) ?? keptItsTemperament];
}

function mannerTaken(run: ToolRun): string | undefined {
  if (run.fact?.kind !== "temperament") return undefined;
  const { manner, favourite } = run.fact;
  const word = isTemperament(manner) ? temperamentWords[manner] : manner;
  return manner === favourite ? `is back to ${word}, its favourite` : `is ${word} for now`;
}

function rowsRunningFrom(entries: readonly TranscriptEntry[], head: number): ToolRun[] {
  const runs: ToolRun[] = [];
  for (const entry of entries.slice(head)) {
    if (entry.kind !== "tool" || !joinsARun(entry.run)) break;
    runs.push(entry.run);
  }
  return runs;
}

function joinsARun(run: ToolRun): boolean {
  return isADisplayTool(run.name) && run.phase !== "asking" && run.child === undefined;
}

function isADisplayTool(name: string): name is DisplayTool {
  return (displayTools as readonly string[]).includes(name);
}

function saysOutside(run: ToolRun): boolean {
  return (
    /"where":\s*"outside"/.test(run.args) ||
    (run.detail ?? []).some((line) => /\boutside\b/i.test(line))
  );
}

function thingsSetOut(run: ToolRun): number {
  const said = run.detail?.[0] ?? "";
  if (said.startsWith("Not set out")) return 0;
  const several = /^Set out (\d+):/.exec(said);
  return several === null ? 1 : Number(several[1]);
}

function sum(counts: readonly number[]): number {
  return counts.reduce((total, count) => total + count, 0);
}

function firstOf(done: readonly ToolRun[], tool: DisplayTool): number {
  return done.findIndex((run) => run.name === tool);
}

function counted(count: number): string {
  return count === 1 ? "1 thing" : `${count} things`;
}
