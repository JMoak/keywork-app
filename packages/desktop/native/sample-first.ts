// The first minute of the sample. Its cards are the live window's own, in the same words and the
// same order; only what they tell of is made up.
import { createHash } from "node:crypto";
import { steadProfile } from "@keywork-app/product";
import type { OutsideAgentReport } from "@keywork-app/protocol";
import { creatureIds } from "../../habitat/src/skins/index.ts";
import { proposeNames } from "../../ui/src/onboarding/names.ts";
import { forwardCard, leftBehindCard } from "../src/main/engine-forward.ts";
import { nodeConsentCard } from "../src/main/node-consent.ts";
import {
  consentGate,
  hatchCard,
  hatchlings,
  lookingCard,
  noProgramCard,
  toldGate,
  updatingCard,
} from "./first.ts";
import type { Gates, Street } from "./gates.ts";
import type { Contact } from "./town.ts";

/**
 * `hatch` is the creature's card answered by the sample itself, to see the whole of it play, and
 * `update` the engine's.
 */
export const firsts = [
  "engine",
  "consent",
  "creature",
  "project",
  "program",
  "hatch",
  "update",
] as const;
export type First = (typeof firsts)[number];

export function firstOf(word: string | undefined): First | undefined {
  return firsts.find((first) => first === word);
}

/** Who is in the town when the window opens; undefined where the sample's own creatures are. */
export function firstCast(first: First): readonly Contact[] | undefined {
  if (first === "engine" || first === "update") return undefined;
  return first === "project" || first === "program" ? [hatched("Fern", 2)] : [];
}

export interface FirstScene {
  wait(ms: number): Promise<void>;
  street(): Street | undefined;
  /** A creature is there from now on. */
  come(creature: Contact): void;
  /** A program answers from now on. */
  found(): void;
}

const machine = "this computer";
const names = proposeNames("sample");
/** The sample's hands: the engine at work, a creature on its way into the engine, a program asked. */
const takes = { update: 6_000, install: 2_600, hatch: 900, look: 2_600, pick: 4_600 } as const;

export async function playFirst(first: First, gates: Gates, scene: FirstScene): Promise<void> {
  if (first === "engine" || first === "update") return engine(gates, scene, first === "update");
  if (first === "program") return program(gates, scene);
  if (first === "project") return;
  if (first === "consent" && !(await background(gates, scene))) return;
  if (first === "hatch") return byItself(gates, scene);
  await creature(gates, scene);
}

async function engine(gates: Gates, { wait }: FirstScene, itself: boolean) {
  const outlook = {
    kind: "needed" as const,
    from: { version: "0.22.0", contract: "1.42.0" },
    to: { version: "0.26.0", contract: "1.47.0" },
    open: [],
    working: ["C:/Stead sample/garden-site"],
    serves: 2,
  };
  const asked = gates.ask(consentGate(forwardCard(outlook, machine, steadProfile)));
  if (itself) await wait(takes.pick);
  else if ((await asked).answer !== "yes") return;
  gates.show(updatingCard);
  await wait(takes.update);
  await gates.ask(toldGate(leftBehindCard(["Keywork"], steadProfile), "Go on"));
}

async function background(gates: Gates, { wait }: FirstScene) {
  const card = nodeConsentCard({
    platform: "win32",
    machine,
    account: "you",
    profile: steadProfile,
  });
  const { answer } = await gates.ask(consentGate(card));
  if (answer === "yes") await wait(takes.install);
  return answer === "yes";
}

async function creature(gates: Gates, { wait, come }: FirstScene) {
  let refused: string | undefined;
  while (true) {
    const { figure = 0, text = "" } = await gates.ask(hatchCard(names, refused));
    await wait(takes.hatch);
    if (/\p{L}/u.test(text)) return come(hatched(text, figure));
    refused = "A name needs a letter.";
  }
}

async function byItself(gates: Gates, { wait, street, come }: FirstScene) {
  const name = names[0] ?? "Fern";
  const place = 3;
  void gates.ask(hatchCard([name]));
  await wait(takes.pick);
  const town = street();
  if (town?.hatching) {
    town.hatching = { ...town.hatching, went: { place, at: Date.now() } };
    town.wake();
  }
  gates.show(undefined);
  await wait(takes.hatch);
  come(hatched(name, place));
}

async function program(gates: Gates, { wait, found }: FirstScene) {
  const missing: OutsideAgentReport[] = [
    {
      id: "claude",
      label: "Claude Code",
      program: "claude",
      standing: "signed-out",
      detail: "Sign in with the program itself: run `claude` in a terminal",
      models: [],
    },
    { id: "codex", label: "Codex", program: "codex", standing: "missing", models: [] },
  ];
  // Nothing has changed the first time he asks again; the second time one answers.
  for (let looks = 0; looks < 2; looks++) {
    await gates.ask(noProgramCard(missing));
    gates.show(lookingCard);
    await wait(takes.look);
  }
  gates.show(undefined);
  found();
}

function hatched(name: string, place: number): Contact {
  const { skin, seed } = hatchlings[place] ?? { skin: "newfie" as const, seed: 7 };
  const conversation = `sample-${name}`;
  return {
    name,
    // The sample's feed knows its creatures by name.
    slug: name,
    conversation,
    key: createHash("sha256").update(conversation).digest("hex"),
    skin: creatureIds.indexOf(skin),
    seed,
    created: new Date().toISOString(),
  };
}
