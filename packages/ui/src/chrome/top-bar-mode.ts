import { type ProductProfile, type TopBarMode, topBarModes } from "@keywork-app/product";
import { createSignal } from "solid-js";
import type { ArgumentChoice } from "../palette/commands.ts";

export interface TopBarPreference {
  mode(): TopBarMode;
  choose(mode: TopBarMode): void;
}

export const topBarMeanings: Readonly<Record<TopBarMode, string>> = {
  attention: "what needs you",
  search: "go to a pane or command",
  off: "the panes get the room",
};

export const topBarNotices: Readonly<Record<TopBarMode, string>> = {
  attention: "top bar shows what needs you",
  search: "top bar shows the search",
  off: "top bar off · bring it back from the end of the status line",
};

export const topBarUsage = "top bar takes attention, search or off";

export function createTopBarPreference(
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
  profile: Pick<ProductProfile, "id" | "topBar">,
): TopBarPreference {
  const key = topBarStorageKey(profile);
  const [mode, setMode] = createSignal(topBarModeOf(storage?.getItem(key)) ?? profile.topBar);
  return {
    mode,
    choose: (chosen) => {
      setMode(chosen);
      storage?.setItem(key, chosen);
    },
  };
}

export function topBarChoice(
  argument: string | undefined,
  current: TopBarMode,
): TopBarMode | undefined {
  const word = argument?.trim().toLowerCase();
  return word === undefined || word === "" ? followingMode[current] : topBarModeOf(word);
}

export function topBarChoices(): ArgumentChoice[] {
  return topBarModes.map((mode) => ({ value: mode, description: topBarMeanings[mode] }));
}

const followingMode: Readonly<Record<TopBarMode, TopBarMode>> = {
  attention: "search",
  search: "off",
  off: "attention",
};

function topBarModeOf(word: string | null | undefined): TopBarMode | undefined {
  return topBarModes.find((mode) => mode === word);
}

function topBarStorageKey(profile: Pick<ProductProfile, "id">): string {
  return `${profile.id}.top-bar`;
}
