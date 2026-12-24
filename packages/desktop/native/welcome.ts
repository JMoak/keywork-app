// The first minute, once the home is open: a creature to work with, then a program for it to work
// through. One card at a time, and none when nothing is missing.
import { isServedRefusal, type ModelsReport } from "@keywork-app/protocol";
import { proposeNames } from "../../ui/src/onboarding/names.ts";
import { sleep } from "../src/main/local-workspaces.ts";
import { agentsIn, somethingAnswers } from "./agents.ts";
import { hatchCard, hatchlings, lookingCard, noProgramCard } from "./first.ts";
import type { Gates } from "./gates.ts";
import type { SetupClient } from "./source.ts";

/** Asks who should work with him until a creature is there. */
export async function hatch(gates: Gates, home: SetupClient) {
  const names = proposeNames(new Date().toISOString());
  let refused: string | undefined;
  while (true) {
    const { figure = 0, text = "" } = await gates.ask(hatchCard(names, refused));
    const { skin, seed } = hatchlings[figure] ?? { skin: "newfie", seed: 7 };
    const made = await home.createCreature({ name: text, skin }).catch(() => undefined);
    if (made && !isServedRefusal(made)) {
      await home.updateCreature(made.slug, { body: { seed } }).catch(() => {});
      return;
    }
    refused = made?.detail ?? "The engine did not answer. Try again.";
  }
}

/**
 * Says which programs are missing until one can work, or a model answers. `ready` settles the first
 * time one does, however that came about, and takes the card away.
 */
export async function findProgram(
  gates: Gates,
  look: () => Promise<ModelsReport | undefined>,
  ready: Promise<void>,
  wait: (ms: number) => Promise<void> = sleep,
) {
  const later = async (ms: number) => {
    await Promise.race([wait(ms), ready]);
    return look();
  };
  let report = await look();
  // Right after it starts the engine has not heard from the programs yet.
  for (let looks = 0; looks < 5 && report && isUnheard(report); looks++)
    report = await later(2_000);
  while (report && !somethingAnswers(report)) {
    const pressed = gates.ask(noProgramCard(agentsIn(report))).then(() => true);
    if (!(await Promise.race([pressed, ready.then(() => false)]))) break;
    gates.show(lookingCard);
    // It answers with what it knows and asks the programs meanwhile.
    await look();
    report = await later(4_000);
  }
  gates.show(undefined);
}

function isUnheard(report: ModelsReport) {
  return !report.agents && !somethingAnswers(report);
}
