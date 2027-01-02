// The pickers under a message: what each says now, what it offers, and the plans in the title bar.
import { clean } from "./source.ts";

export const pickers = ["project", "creature", "agent", "effort", "asks"] as const;
export type Picker = (typeof pickers)[number];
/** The list behind the project's name in an open job's head. It is no picker of the message's. */
export const placePicker = "place";

export interface Pick {
  readonly id: Picker;
  readonly words: string;
  /** Said after them in the quiet tone: the model of an agent. */
  readonly quiet?: string | undefined;
  /** Whether it opens a list. One that does not is plain words. */
  readonly free: boolean;
}

export interface Choice {
  readonly id: string;
  readonly name: string;
  readonly group?: string | undefined;
  readonly note?: string | undefined;
  /** A quiet word beside the name: which one is the default. */
  readonly tag?: string | undefined;
  readonly chosen?: boolean | undefined;
  /** It only tells, such as a program that is not signed in: a press on it does nothing. */
  readonly tells?: boolean | undefined;
}

/** One plan as the title bar shows it, and every limit on it for the card behind the gauge. */
export interface Plan {
  readonly name: string;
  readonly percent: number;
  readonly resets: string;
  /** How old the reading is, when it is old enough to matter; else empty. */
  readonly read?: string | undefined;
  readonly limits?: readonly PlanLimit[] | undefined;
}

export interface PlanLimit {
  readonly label: string;
  readonly percent: number;
  readonly resets: string;
}

export function controlsFrame(turn: number, picks: readonly Pick[]) {
  return [
    "controls",
    turn,
    picks.length,
    ...picks.flatMap(({ id, words, quiet, free }) => [
      id,
      clean(words, 120),
      clean(quiet ?? "", 120),
      free ? 1 : 0,
    ]),
  ].join("\t");
}

export function pickerNumbers() {
  const numbers = new Map<Picker, Map<string, string>>();
  let turn: number | undefined;
  return (at: number, picker: Picker, rows: readonly Choice[], typed: string) => {
    if (at !== turn) numbers.clear();
    turn = at;
    const known = numbers.get(picker) ?? new Map<string, string>();
    numbers.set(picker, known);
    const visible = new Map<string, Choice>();
    const numbered = matching(rows, typed).map((row) => {
      const id = known.get(row.id) ?? String(known.size);
      known.set(row.id, id);
      if (!row.tells) visible.set(id, row);
      return { ...row, id };
    });
    return { frame: choicesFrame(at, picker, numbered), visible };
  };
}

function matching(choices: readonly Choice[], typed: string) {
  if (!typed) return choices;
  const words = typed.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  return choices.filter(({ name, group, note }) => {
    const text = `${name}\n${group ?? ""}\n${note ?? ""}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function choicesFrame(
  turn: number,
  picker: Picker | typeof placePicker,
  choices: readonly Choice[],
  typed = "",
  none = "Nothing matches.",
) {
  const rows = matching(choices, typed);
  return [
    "choices",
    turn,
    picker,
    rows.length ? "" : none,
    rows.length,
    ...rows.flatMap(({ group, id, name, note, tag, chosen, tells }) => [
      clean(group ?? "", 120),
      id,
      clean(name, 200),
      clean(note ?? "", 200),
      clean(tag ?? "", 40),
      tells ? 2 : chosen ? 1 : 0,
    ]),
  ].join("\t");
}

/** From this share of a plan on, its gauge is amber. */
const warmFrom = 80;
const limitsShown = 8;

export function plansFrame(plans: readonly Plan[]) {
  return [
    "plans",
    plans.length,
    ...plans.flatMap(({ name, percent, resets, read, limits = [] }) => {
      const listed = limits.slice(0, limitsShown);
      return [
        clean(name, 40),
        ...usedFields(percent),
        clean(resets, 160),
        clean(read ?? "", 60),
        listed.length,
        ...listed.flatMap((limit) => [
          clean(limit.label, 80),
          ...usedFields(limit.percent),
          clean(limit.resets, 160),
        ]),
      ];
    }),
  ].join("\t");
}

/** What is used, never none when a little is, and whether that is enough for amber. */
function usedFields(percent: number) {
  const used = Math.min(100, Math.max(percent > 0 ? 1 : 0, Math.round(percent)));
  return [used, used >= warmFrom ? 1 : 0];
}

export function isPicker(value: string | undefined): value is Picker {
  return pickers.some((picker) => picker === value);
}
