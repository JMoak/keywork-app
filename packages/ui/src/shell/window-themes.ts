import type { ConsoleClient, ServerFeed } from "@keywork-app/client";
import { type Setting, twinTheme } from "@keywork-app/protocol";
import { createSignal } from "solid-js";
import type { AppAction } from "../keys/actions.ts";
import type { NotShown, Outfit } from "../theme/attire.ts";
import { onReconnected } from "./surfaces-store.ts";

// Choices the keeper has not ruled on yet, each with its alternatives. The values in
// `windowThemePicks` are the design's picks; a ruling changes one line there. The act's name and
// its key are the first lines of `turnOverAction`.

// Where the theme a creature chose is shown: on whatever it set out wherever that stands, on panes
// outside the console and work panes inside it, or only outside.
export const shownPlaces = ["everywhere", "outside-and-work-inside", "outside-only"] as const;

export type ShownPlaces = (typeof shownPlaces)[number];

export interface WindowThemePicks {
  readonly creaturesMayChoose: boolean;
  readonly shownWhere: ShownPlaces;
}

export const windowThemePicks: WindowThemePicks = {
  creaturesMayChoose: true,
  shownWhere: "everywhere",
};

export const turnOverActionId = "pane.turn-over";

export const turnOverAction: AppAction = {
  chords: "leader shift+q",
  help: "turn this pane over to its light or dark twin (again turns it back)",
  command: {
    name: "turn-over",
    label: "turn this pane over",
    aliases: ["flip", "twin", "light", "dark"],
    description:
      "turn this pane over to the light or dark twin of its theme; again turns it back, and a pane whose theme a creature chose goes back to your own",
  },
  invoke: (target) => target.turnOverPane?.(),
};

export const creatureThemesActionId = "themes.creatures";

export const creatureThemesAction: AppAction = {
  chords: "none",
  help: "creatures may choose a theme for what they set out, or every window keeps yours",
  command: {
    name: "creature-themes",
    label: "creatures may choose a theme for what they set out, or not",
    aliases: ["theme-by-creatures", "themes-by-creatures"],
    description:
      "let a creature choose another theme for a window it sets out, or keep every window in your own; a creature that asks while this is off is told",
  },
  invoke: (target) => target.toggleCreatureThemes?.(),
};

export const windowThemeWords = {
  nothingFocused: "No pane is focused, so nothing turned.",
  creaturesMay:
    "Creatures may choose a theme for what they set out. Turning a window over gives it yours.",
  creaturesMayNot: "Every window keeps your theme. A creature that asks for another is told so.",
  aCreature: "A creature",
} as const;

// What the creature reads beside a setting whose theme does not show, where the engine cannot
// know it. Turned off, the engine says so itself.
export const notShownNotes: Readonly<Partial<Record<NotShown, string>>> = {
  "keepers-hand": "theme not shown: the keeper chose his own",
  "keeps-the-window": "theme not shown where it stands",
  "no-twin": "twin not shown: the keeper's theme has none",
  "no-such-theme": "theme not shown: none by that name here",
};

export function shownWhere(
  where: ShownPlaces,
  pane: { readonly outside: boolean; readonly work: boolean },
): boolean {
  if (where === "everywhere") return true;
  return pane.outside || (where === "outside-and-work-inside" && pane.work);
}

// What the turn control says before it is pressed.
export function turnOverTitle(outfit: Outfit, chord: string | undefined): string {
  const words = turnOverWordsFor(outfit);
  return chord === undefined || chord === "" ? words : `${words} · ${chord}`;
}

export interface CreatureThemes {
  mayChoose(): boolean;
  allow(may: boolean): void;
  onChange(listener: () => void): () => void;
}

export const creatureThemesStorageKey = "keywork.theme.creatures";

type KeptIn = Pick<Storage, "getItem" | "setItem">;

// One preference for each storage, so the console that draws and the connection that tells the
// engine read the same one.
export function creatureThemesIn(storage: KeptIn | undefined): CreatureThemes {
  if (storage === undefined) return createCreatureThemes(undefined);
  const kept = preferences.get(storage) ?? createCreatureThemes(storage);
  preferences.set(storage, kept);
  return kept;
}

export function createCreatureThemes(storage: KeptIn | undefined): CreatureThemes {
  const [may, setMay] = createSignal(allowedBy(storage?.getItem(creatureThemesStorageKey)));
  const listeners = new Set<() => void>();
  return {
    mayChoose: may,
    allow: (allowed) => {
      setMay(allowed);
      storage?.setItem(creatureThemesStorageKey, allowed ? "on" : "off");
      for (const listener of [...listeners]) listener();
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// The engine keeps whether a creature's theme shows in memory only, so it is told on attach, on
// every change, and again whenever the stream comes back, which is also how a restart shows.
export function tellTheEngineWhetherThemesShow(
  themes: CreatureThemes,
  client: Pick<ConsoleClient, "reportTheme">,
  feed: Pick<ServerFeed, "onNotice">,
): () => void {
  const tell = (): void => {
    void Promise.resolve()
      .then(() => client.reportTheme(themes.mayChoose()))
      .catch(() => undefined);
  };
  const stops = [themes.onChange(tell), onReconnected(feed, tell)];
  tell();
  return () => {
    for (const stop of stops) stop();
  };
}

export type ToldSetting = Pick<Setting, "id" | "themeBy">;

// Tells the engine that the keeper chose a setting's theme, so its creature learns it: once for
// each act of his hand, and not at all once the engine's own row says so.
export function createHandTeller(
  clearTheme: (setting: ToldSetting) => Promise<boolean>,
): (setting: ToldSetting | undefined) => void {
  const telling = new Set<string>();
  return (setting) => {
    if (setting === undefined || setting.themeBy === "keeper" || telling.has(setting.id)) return;
    telling.add(setting.id);
    const told = (): boolean => telling.delete(setting.id);
    void clearTheme(setting).then(told, told);
  };
}

const preferences = new WeakMap<KeptIn, CreatureThemes>();

function turnOverWordsFor(outfit: Outfit): string {
  if (outfit.source === "creature")
    return `${outfit.by ?? windowThemeWords.aCreature} chose this theme. Turn over for your own`;
  if (outfit.source === "pane" && outfit.choice === twinTheme) return "Turn back over";
  const other = outfit.theme.appearance === "dark" ? "light" : "dark";
  return outfit.theme.pair === undefined
    ? `${outfit.theme.name} has no ${other} twin`
    : `Turn over to its ${other} twin`;
}

function allowedBy(stored: string | null | undefined): boolean {
  if (stored === "on") return true;
  return stored === "off" ? false : windowThemePicks.creaturesMayChoose;
}
