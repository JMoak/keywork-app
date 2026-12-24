// The cards of the first minute: one question at a time, standing in the ordinary window where the
// work will be. Whoever needs an answer asks here; the window draws the words and sends back a place.
import { clean } from "./source.ts";

export interface Gate {
  readonly title: string;
  /** What he should know before he answers, a sentence or two to a line. */
  readonly lines: readonly string[];
  readonly answers: readonly GateAnswer[];
  /** Creatures to pick one from, by the figure and the hue the town draws them with. */
  readonly figures?: readonly GateFigure[] | undefined;
  /** A line to write in, with what stands in it already. */
  readonly field?: { readonly hint: string; readonly value: string } | undefined;
}

export interface GateAnswer {
  readonly id: string;
  readonly label: string;
  /** The one that goes on, and the one that leaves everything as it is. */
  readonly plain?: "allow" | "deny" | undefined;
}

export interface GateFigure {
  readonly figure: string;
  readonly hue: string;
}

export interface GateReply {
  readonly answer: string;
  readonly text?: string | undefined;
  readonly figure?: number | undefined;
}

export interface Gates {
  /** Shows a card and waits for its answer. A later card takes the place of an earlier one. */
  ask(gate: Gate): Promise<GateReply>;
  /** Shows a card that only tells, such as what is under way; undefined takes any card away. */
  show(gate: Gate | undefined): void;
}

/** The creatures of the card that asks who should work with him, for the town to play. */
export interface Hatching {
  readonly figures: readonly GateFigure[];
  readonly since: number;
  /** The one he chose and when: it goes to its door. Unset while he still picks. */
  readonly went?: { readonly place: number; readonly at: number } | undefined;
}

/** The part of the town's doings that a card with creatures reaches. */
export interface Street {
  hatching?: Hatching | undefined;
  wake(): void;
}

export const noGates: Gates = { ask: () => new Promise(() => {}), show: () => {} };

export function makeGates(emit: (line: string) => void, street?: Street) {
  let serial = 0;
  let standing: { gate: Gate; settle?: (reply: GateReply) => void } | undefined;

  function hatch(next: Hatching | undefined) {
    if (!street || street.hatching === next) return;
    street.hatching = next;
    street.wake();
  }

  function put(gate: Gate | undefined, settle?: (reply: GateReply) => void) {
    if (!gate && !standing) return;
    // One he has chosen is on its way to its door, whatever card comes meanwhile.
    if (gate?.figures?.length) hatch({ figures: gate.figures, since: Date.now() });
    else if (!street?.hatching?.went) hatch(undefined);
    standing = gate && { gate, ...(settle && { settle }) };
    emit(gateFrame(++serial, gate));
  }

  /** `gate <serial> <place of the answer> <place of the figure or -> <text, or ->` */
  function receive([at, place, figure, text]: readonly string[], read: TextReader) {
    if (!standing?.settle || at !== String(serial)) return;
    const { gate, settle } = standing;
    const answer = isPlace(place) ? gate.answers[Number(place)] : undefined;
    const picked = figure !== "-" && isPlace(figure) ? Number(figure) : undefined;
    const words = text === "-" ? undefined : read(text);
    if (!answer || (gate.figures && !gate.figures[picked ?? -1])) return;
    if (gate.field && answer.plain !== "deny" && !words?.trim()) return;
    if (picked !== undefined && street?.hatching && answer.plain !== "deny")
      hatch({ ...street.hatching, went: { place: picked, at: Date.now() } });
    put(undefined);
    settle({ answer: answer.id, text: words?.trim(), figure: picked });
  }

  return {
    gates: {
      ask: (gate: Gate) => new Promise<GateReply>((settle) => put(gate, settle)),
      show: (gate: Gate | undefined) => put(gate),
    } satisfies Gates,
    receive,
  };
}

type TextReader = (hex: string | undefined) => string | undefined;

export function gateFrame(serial: number, gate: Gate | undefined) {
  if (!gate) return ["gate", serial].join("\t");
  const { title, lines, answers, figures = [], field } = gate;
  return [
    "gate",
    serial,
    clean(title, 200),
    lines.map((line) => clean(line, 600)).join("\x1f"),
    field ? 1 : 0,
    clean(field?.hint ?? "", 120),
    clean(field?.value ?? "", 64),
    figures.length,
    ...figures.flatMap(({ figure, hue }) => [figure, hue]),
    answers.length,
    ...answers.flatMap(({ label, plain }) => [
      plain === "allow" ? "y" : plain === "deny" ? "n" : "",
      clean(label, 120),
    ]),
  ].join("\t");
}

function isPlace(value: string | undefined): value is string {
  return value !== undefined && /^(0|[1-9]\d?)$/.test(value);
}
