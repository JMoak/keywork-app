// What the agent program behind a model says for itself: the modes it may work in, and the
// choices it offers for one request. Its own words in its own order; Stead adds none of its own.
//
// Both shapes live here alone: `Desk.picks` and `Desk.choices` read a program's modes, and
// `askFrame` a request's offers.
import type { OfferedAnswer, OutsideMode } from "@keywork-app/protocol";
import type { Choice, Pick } from "./picks.ts";
import { clean } from "./source.ts";

/** One of the ways a program may work, in its own words. */
export type Mode = OutsideMode;

/** One of the choices a program offers for one request, in its own words. */
export interface Offer {
  readonly id: string;
  readonly label: string;
  readonly note?: string | undefined;
  /** The one that plainly allows this request, and the one that turns it down. */
  readonly plain?: "allow" | "deny" | undefined;
}

export interface Program {
  readonly name: string;
  readonly modes: readonly Mode[];
}

/** How a model with no program behind it works: the engine's one level, which nothing changes. */
export const engineLevel = "Asks before it acts";

/** What the engine itself offers for a request of its own: this once, or not. */
export const engineOffers: readonly Offer[] = [
  { id: "allow", label: "Allow once", plain: "allow" },
  { id: "deny", label: "Deny", plain: "deny" },
];

/** A program's choices for one request: which plainly allows it, and which turns it down. */
export function programOffers(choices: readonly OfferedAnswer[]): Offer[] {
  const plainly = (id: string, verdict: OfferedAnswer["verdict"]) =>
    choices.find((choice) => choice.id === id) ??
    choices.find((choice) => choice.verdict === verdict);
  const allow = plainly("allow", "granted");
  const deny = plainly("deny", "denied");
  return choices.map((choice) => ({
    id: choice.id,
    label: choice.label,
    note: choice.note,
    plain: choice === allow ? "allow" : choice === deny ? "deny" : undefined,
  }));
}

/** The mode in use: the one named while the program has it, else the program's default. */
export function modeOf(program: Program | undefined, id: string | undefined): Mode | undefined {
  const modes = program?.modes ?? [];
  return modes.find((mode) => mode.id === id) ?? modes.find(({ starting }) => starting) ?? modes[0];
}

export function modePick(program: Program | undefined, id: string | undefined): Pick {
  const mode = modeOf(program, id);
  return { id: "asks", words: mode?.label ?? engineLevel, free: mode !== undefined };
}

export function modeChoices(program: Program | undefined, id: string | undefined): Choice[] {
  const now = modeOf(program, id);
  return (program?.modes ?? []).map((mode) => ({
    id: mode.id,
    name: mode.label,
    note: mode.note,
    tag: mode.starting ? "default" : undefined,
    chosen: mode === now,
  }));
}

/** The most choices one request shows. A program offers two to four. */
const offerLimit = 6;

/** The choices the window shows, in their order: when there are too many, both plain ones stay. */
export function offersShown(offers: readonly Offer[]) {
  const room = offerLimit - offers.filter(({ plain }) => plain).length;
  const others = offers.filter(({ plain }) => !plain).slice(0, room);
  return offers.filter((offer) => offer.plain || others.includes(offer));
}

/**
 * A request's choices as they go to the window: `y` allows, `n` turns down, the rest `a b c`.
 * Each goes whole, in the program's words: the window wraps what is long and cuts nothing.
 */
export function offerFields(offers: readonly Offer[]) {
  const listed = offersShown(offers);
  const spare = [..."abcdefg"];
  return [
    listed.length,
    ...listed.flatMap(({ label, note, plain }) => [
      plain === "allow" ? "y" : plain === "deny" ? "n" : (spare.shift() ?? ""),
      clean(label, offerWords),
      clean(note ?? "", offerWords),
    ]),
  ];
}
/** The most of one choice's words, and of its note, that goes to the window. */
export const offerWords = 600;

// Below: the offline sample's programs. The live engine says its own.

export const samplePrograms: Readonly<Record<string, Program>> = {
  Claude: {
    name: "Claude Code",
    modes: [
      {
        id: "ask",
        label: "Ask before edits",
        note: "Asks before it changes a file or runs a command",
        starting: true,
      },
      { id: "accept", label: "Accept edits", note: "Changes files, and asks before a command" },
      { id: "plan", label: "Plan", note: "Reads and plans, and changes nothing" },
      { id: "bypass", label: "Bypass permissions", note: "Works without asking" },
    ],
  },
  ChatGPT: {
    name: "Codex",
    modes: [
      { id: "read", label: "Read only", note: "Reads and answers, and changes nothing" },
      {
        id: "auto",
        label: "Auto",
        note: "Works in this project, and asks to go beyond it",
        starting: true,
      },
      { id: "full", label: "Full access", note: "Works anywhere without asking" },
    ],
  },
};

/** What each program offers for the command the sample asks to run. */
export const sampleOffers: Readonly<Record<string, readonly Offer[]>> = {
  Claude: [
    { id: "yes", label: "Yes", plain: "allow" },
    { id: "always", label: "Yes, and don't ask again" },
    { id: "no", label: "No", plain: "deny" },
  ],
  ChatGPT: [
    { id: "proceed", label: "Yes, proceed", plain: "allow" },
    { id: "session", label: "Yes, and don't ask again for this command", note: "In this session" },
    { id: "tell", label: "No, and tell Codex what to do differently", plain: "deny" },
  ],
};
