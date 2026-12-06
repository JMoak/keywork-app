import { type Accessor, createEffect, createRoot, createSignal, on, onCleanup } from "solid-js";
import type { CompanionHost, Presence, ScreenBox } from "../companion/port.ts";
import type { SteadBeside } from "../companion/stead-beside.ts";
import type { SteadStands } from "../host/port.ts";
import { smallSteadTimes } from "./picks.ts";
import type { PanelRect } from "./port.ts";

export interface CompanionTurnSeams {
  readonly companion: CompanionHost | undefined;
  readonly stands: Accessor<SteadStands>;
  readonly panelShown: Accessor<boolean>;
  readonly kit: Accessor<string | undefined>;
  switchOn(): void;
  say(line: string): void;
}

// Where the next standing of the panel comes from: the companion's place it takes, and the turn's
// fade. Read once, by the next stand.
export interface TurnAsked {
  readonly inThePlaceOf?: PanelRect | undefined;
}

export interface CompanionTurn {
  // The companion floats, or may float by its own rules, where the panel would stand.
  readonly companionThere: Accessor<boolean>;
  readonly companionCanFloat: Accessor<boolean>;
  readonly turnedInto: Accessor<boolean>;
  takeTurnAsked(): TurnAsked | undefined;
  intoThePanel(companionAt: ScreenBox): Promise<void>;
  intoTheCompanion(): Promise<void>;
  // The companion's own way to the stead, which now turns it into the panel and back.
  readonly asTheStead: SteadBeside;
}

export const turnWords = {
  companionOff:
    "The companion is off, so the panel cannot turn into it. Turn it on with companion in the palette.",
} as const;

// How long the companion waits for the panel to begin to show before it goes anyway.
export const panelShowsWithinMs = 1_500;

function pause(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

// The companion and the small stead are two sizes of one thing: one turns into the other. The
// companion floating by its own rules holds the place; hidden, it leaves the place to the panel,
// which then stands where it stood. Turning back shows the companion again where it was while the
// panel fades away; turning into the panel is the same crossfade the other way: the companion
// stays until the panel has faded in over it, and only then goes.
export function createCompanionTurn(seams: CompanionTurnSeams): CompanionTurn {
  const { companion } = seams;
  const [presence, setPresence] = createSignal<Presence>();
  const [turnedInto, setTurnedInto] = createSignal(false);
  const [givingWay, setGivingWay] = createSignal(false);
  let asked: TurnAsked | undefined;
  if (companion !== undefined) {
    void companion.presence().then(setPresence, () => undefined);
    onCleanup(companion.onPresenceChanged(setPresence));
  }
  const companionThere = (): boolean => (presence()?.window ?? "none") !== "none" && !givingWay();
  const companionCanFloat = (): boolean => presence()?.mode === "floating";
  createEffect(
    on(seams.stands, (now, was) => {
      if (was === "behind" && now === "in-front") setTurnedInto(false);
    }),
  );
  const panelBegunToShow = (): Promise<void> =>
    new Promise((begun) => {
      const waiting = createRoot((stop) => {
        createEffect(() => {
          if (!seams.panelShown()) return;
          stop();
          clearTimeout(gaveUp);
          begun();
        });
        return stop;
      });
      const gaveUp = setTimeout(() => {
        waiting();
        begun();
      }, panelShowsWithinMs);
    });

  const intoThePanel = async (companionAt: ScreenBox): Promise<void> => {
    if (companion === undefined) return;
    seams.switchOn();
    asked = { inThePlaceOf: companionAt };
    setGivingWay(true);
    setTurnedInto(true);
    await panelBegunToShow();
    await pause(smallSteadTimes.turnsIntoMs);
    await companion.hide().catch(() => undefined);
    setGivingWay(false);
  };

  const intoTheCompanion = async (): Promise<void> => {
    if (companion === undefined) return;
    if (!companionCanFloat()) {
      seams.say(turnWords.companionOff);
      return;
    }
    asked = {};
    setGivingWay(false);
    setTurnedInto(false);
    await companion.show().catch(() => undefined);
  };

  return {
    companionThere,
    companionCanFloat,
    turnedInto,
    takeTurnAsked: () => {
      const taken = asked;
      asked = undefined;
      return taken;
    },
    intoThePanel,
    intoTheCompanion,
    asTheStead: {
      shown: () => !companionThere() && seams.panelShown(),
      kit: seams.kit,
      reveal: (_creature, beside) => intoThePanel(beside),
      putAway: async () => {
        await intoTheCompanion();
        return false;
      },
      onAway: () => () => undefined,
      dispose: () => undefined,
    },
  };
}
