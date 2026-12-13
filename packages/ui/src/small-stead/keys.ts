import {
  feedFocusAction,
  feedFocusActionId,
  feedNeedsAction,
  feedNeedsActionId,
} from "../feed/actions.ts";

export function panelFeedChords(action: string): readonly string[] {
  const binding =
    action === feedFocusActionId
      ? feedFocusAction
      : action === feedNeedsActionId
        ? feedNeedsAction
        : undefined;
  if (!binding) return [];
  return typeof binding.chords === "string" ? [binding.chords] : binding.chords;
}

// Keys of the panel while it holds the keyboard, beyond walking and pressing the places: the turn
// into the companion, which the companion takes too, so one key turns either into the other; the
// feed's own walking key, which puts the keyboard in the rows below the town (Esc gives it back);
// and the key that opens the line to talk to a creature, which the companion takes too.
export const panelKeys = {
  companion: "c",
  rows: "j",
  talk: "t",
} as const;
