export type CompanionMenuAction =
  | "open"
  | "hide"
  | "still"
  | "quiet"
  | "size"
  | "switch-creature"
  | "show-stead"
  | "settings";

export type CompanionMenuItem =
  | { kind: "separator" }
  | { kind: "action"; label: string; action: CompanionMenuAction; payload?: string }
  | { kind: "toggle"; label: string; action: CompanionMenuAction; checked: boolean }
  | { kind: "choice"; label: string; action: CompanionMenuAction; payload: string; chosen: boolean }
  | { kind: "submenu"; label: string; items: readonly CompanionMenuItem[] };

export interface CompanionMenuState {
  still: boolean;
  quiet: boolean;
  size: number;
  creatures: readonly { slug: string; name: string }[];
  // The creature the companion stays as; nobody while it is whoever needs him.
  staysAs?: string | undefined;
  steadOut?: boolean | undefined;
}

// The choice beside the creatures' names; the console reads the same word.
export const followsNeed = "whoever-needs-you";
export const followsNeedLabel = "Whoever needs you";
export const whoStandsLabel = "Companion";

export const sizeStops: readonly number[] = [50, 75, 100, 125, 150, 200];
export const defaultSize = 100;

export function companionMenu(state: CompanionMenuState): CompanionMenuItem[] {
  return [
    { kind: "action", label: "Open the console", action: "open" },
    {
      kind: "action",
      label: state.steadOut === true ? "Put the stead away" : "Show the stead",
      action: "show-stead",
    },
    { kind: "separator" },
    { kind: "action", label: "Hide", action: "hide" },
    { kind: "toggle", label: "Still", action: "still", checked: state.still },
    { kind: "toggle", label: "Quiet", action: "quiet", checked: state.quiet },
    { kind: "submenu", label: "Size", items: sizeItems(state.size) },
    ...whoStands(state),
    { kind: "separator" },
    { kind: "action", label: "Settings…", action: "settings" },
  ];
}

function sizeItems(size: number): CompanionMenuItem[] {
  return [
    ...sizeStops.map(
      (stop): CompanionMenuItem => ({
        kind: "choice",
        label: `${stop}%`,
        action: "size",
        payload: String(stop),
        chosen: stop === size,
      }),
    ),
    { kind: "separator" },
    { kind: "action", label: "Reset", action: "size", payload: String(defaultSize) },
  ];
}

// One group of choices with no line between them: the menu marks exactly one of a group.
function whoStands(state: CompanionMenuState): CompanionMenuItem[] {
  if (state.creatures.length < 2) return [];
  const staysAs = state.creatures.find(({ slug }) => slug === state.staysAs)?.slug;
  return [
    {
      kind: "submenu",
      label: whoStandsLabel,
      items: [
        {
          kind: "choice",
          label: followsNeedLabel,
          action: "switch-creature",
          payload: followsNeed,
          chosen: staysAs === undefined,
        },
        ...state.creatures.map(
          ({ slug, name }): CompanionMenuItem => ({
            kind: "choice",
            label: name,
            action: "switch-creature",
            payload: slug,
            chosen: slug === staysAs,
          }),
        ),
      ],
    },
  ];
}
