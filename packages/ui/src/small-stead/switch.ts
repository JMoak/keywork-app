import type { AppAction } from "../keys/actions.ts";

export const smallSteadToggleActionId = "small-stead.toggle";

export const smallSteadToggleAction: AppAction = {
  chords: "leader shift+z",
  help: "turn the stead's small panel on or off",
  command: {
    name: "small-stead",
    label: "the stead's small panel on or off",
    aliases: ["mini-stead"],
    description:
      "turn the stead's small panel on or off; when it is on it stands on top of your other apps while the stead is behind them",
  },
  invoke: (target) => target.toggleSmallStead?.(),
};

export const smallSteadWords = {
  on: "The small panel is on: it stands on top of your other apps while the stead is behind them.",
  off: "The small panel is off. The same key, or small-stead in the palette, turns it on again.",
  fewer: "fewer",
  more: (count: number): string => `+${count}`,
  showMore: (count: number): string => `${count} more on the feed; show more of them`,
  showFewer: "show fewer",
} as const;
