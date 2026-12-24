// The cards of the first minute, in their words. The live window and the sample both take them from
// here, so what he reads in one is what he reads in the other.
import type { OutsideAgentReport } from "@keywork-app/protocol";
import type { creatureIds } from "../../habitat/src/skins/index.ts";
import type { ConsentCard, FailureCard } from "../src/main/node-consent.ts";
import type { Gate } from "./gates.ts";

type SkinId = (typeof creatureIds)[number];

export interface Hatchling {
  readonly skin: SkinId;
  /** What the town draws its coat from. */
  readonly seed: number;
  readonly hue: string;
}

/** The four who offer themselves, in the order they stand and the order of the card's figures. */
export const hatchlings: readonly Hatchling[] = [
  { skin: "newfie", seed: 7, hue: "yellow" },
  { skin: "beaver", seed: 3, hue: "mint" },
  { skin: "folio", seed: 0, hue: "violet" },
  { skin: "hippo", seed: 5, hue: "orange" },
];

/** `refused` is the engine's sentence about the last name he tried. */
export function hatchCard(names: readonly string[], refused?: string): Gate {
  return {
    title: "Who should work with you?",
    lines: refused ? [refused] : ["Pick one and give it a name."],
    figures: hatchlings.map(({ skin, hue }) => ({ figure: skin, hue })),
    field: { hint: "Its name", value: names[0] ?? "" },
    answers: [{ id: "hatch", label: "Hatch", plain: "allow" }],
  };
}

export function noProgramCard(agents: readonly OutsideAgentReport[]): Gate {
  return {
    title: "Stead works through Claude Code or Codex.",
    lines: agents.map((agent) => `${agent.label} · ${whyNotReady(agent)}`),
    answers: [{ id: "again", label: "Look again", plain: "allow" }],
  };
}

/** The engine still waits for this program's first answer. One that failed to answer says so. */
export function isBeingAsked({
  standing,
  detail,
}: Pick<OutsideAgentReport, "standing" | "detail">): boolean {
  return standing === "unknown" && !detail;
}

export function whyNotReady(agent: OutsideAgentReport): string {
  const { standing, detail } = agent;
  if (detail) return detail;
  if (isBeingAsked(agent)) return "Has not answered yet";
  return standing === "missing" ? "Not installed on this computer" : "It did not say how it stands";
}

/** A card of `src/main` that waits for a yes or a no. */
export function consentGate({ message, detail, install, decline }: ConsentCard): Gate {
  return {
    title: message,
    lines: detail.split("\n\n"),
    answers: [
      { id: "yes", label: install, plain: "allow" },
      { id: "no", label: decline, plain: "deny" },
    ],
  };
}

/** A card of `src/main` that tells how something went; `goOn` is the word on its one answer. */
export function toldGate({ message, detail }: FailureCard, goOn: string): Gate {
  return {
    title: message,
    lines: detail.split("\n\n"),
    answers: [{ id: "on", label: goOn, plain: "allow" }],
  };
}

export const startingCard: Gate = { title: "Starting the engine.", lines: [], answers: [] };
export const updatingCard: Gate = { title: "Updating the engine.", lines: [], answers: [] };
export const lookingCard: Gate = { title: "Looking again.", lines: [], answers: [] };

export function folderTitle(creature: string): string {
  return `Choose a folder for ${creature} to work in`;
}
