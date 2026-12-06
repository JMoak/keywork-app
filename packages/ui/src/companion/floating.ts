import type { SteadPlace } from "@keywork-app/protocol";
import { createSignal } from "solid-js";
import type { AppAction } from "../keys/actions.ts";
import type { CompanionCreature } from "./port.ts";
import type { CompanionSwitch } from "./switch.tsx";

export const companionSwitchActionId = "companion.switch";

// The choice beside the creatures' names, in the command and in the companion's menu.
export const followsNeed = "whoever-needs-you";
export const followsNeedWords = "whoever needs you";

export const companionSwitchAction: AppAction = {
  chords: "leader shift+v",
  help: "choose who stands as the companion",
  command: {
    name: "switch-creature",
    label: "switch creature",
    aliases: ["switch", "float"],
    description:
      "choose who floats on the desktop: whoever needs you, or one creature it stays as; the profile and chores follow the creature you chose",
    argument: {
      hint: "creature",
      choices: (shell) => [
        { value: followsNeed, description: followsNeedWords },
        ...(shell.companion?.residents() ?? []).map((resident) => ({
          value: resident.slug ?? resident.name,
          label: resident.name,
        })),
      ],
    },
  },
  invoke: (target, argument) => target.switchCompanion(argument),
};

export const companionSteadActionId = "companion.stead";

export const companionSteadAction: AppAction = {
  chords: "leader shift+home",
  help: "turn the companion into the small panel, or the panel back into the companion",
  command: {
    name: "companion-stead",
    label: "the companion and the small panel, one into the other",
    aliases: ["reveal-stead", "turn-companion"],
    description:
      "turn the floating companion into the stead's small panel where it stands; again, or c in the panel, turns it back",
  },
  invoke: (target) => target.toggleCompanionStead(),
};

// One act of his on who stands. `stays` is said only by the Companion choice (its menu, the
// command): it stays as `creature`, or follows need. `now` is a figure pressed at the companion:
// this one whatever needs him already, and the one it stays as while it stays as one. A creature
// alone is his choice made elsewhere, which never moves a companion that stays.
export interface Chose {
  readonly creature?: string;
  readonly stays?: boolean;
  readonly now?: true;
}

export function createCompanionController() {
  const listening = new Set<(chose: Chose) => void>();
  const tell = (chose: Chose): void => {
    for (const listener of [...listening]) listener(chose);
  };
  let askForStead: (() => void) | undefined;
  const [floating, noteFloating] = createSignal<string>();
  const [standing, noteStanding] = createSignal<string>();
  const [residents, noteResidents] = createSignal<readonly CompanionCreature[]>([]);
  const [toggle, setToggle] = createSignal<CompanionSwitch>();
  const choose = (slug: string | undefined): void => {
    const creature = slug?.trim();
    if (creature !== undefined && creature !== "") tell({ creature });
  };
  return {
    onChose: (listener: (chose: Chose) => void): (() => void) => {
      listening.add(listener);
      return () => listening.delete(listener);
    },
    switchTo: (choice: string | undefined): void => {
      const said = choice?.trim();
      if (said === undefined || said === "") return;
      tell(said === followsNeed ? { stays: false } : { creature: said, stays: true });
    },
    choose,
    chooseNow: (slug: string): void => tell({ creature: slug, now: true }),
    choosePlace: (place: SteadPlace): void => {
      if (place.kind === "workshop" || place.kind === "project") choose(place.creature);
    },
    toggleStead: (): void => askForStead?.(),
    bindStead: (ask: () => void): (() => void) => {
      askForStead = ask;
      return () => {
        if (askForStead === ask) askForStead = undefined;
      };
    },
    // The creature he chose, which the console's panes follow.
    floating,
    noteFloating,
    // Who stands as the companion now: his creature, or whoever needs him.
    standing,
    noteStanding,
    residents,
    noteResidents,
    toggle,
    bindToggle: (controller: CompanionSwitch): (() => void) => {
      setToggle(controller);
      return () => setToggle((current) => (current === controller ? undefined : current));
    },
  };
}

export type CompanionController = ReturnType<typeof createCompanionController>;
