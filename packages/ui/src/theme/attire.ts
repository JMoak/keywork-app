import { systemThemeName, twinTheme } from "@keywork-app/protocol";
import { type Accessor, createMemo, createSignal, getOwner, runWithOwner, untrack } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { z } from "zod";
import type { PaneId } from "../layout/index.ts";
import type { Theme } from "./schema.ts";
import { keyworkNight } from "./themes.ts";
import type { Fitting, Wardrobe } from "./wardrobe.ts";

export type AttireTarget =
  | { readonly kind: "window" }
  | { readonly kind: "arc"; readonly slug: string }
  | { readonly kind: "pane"; readonly id: PaneId }
  | { readonly kind: "panes"; readonly ids: readonly PaneId[] };

// Who chose what a pane wears, strongest first: the keeper's own hand on that pane, the creature
// that set it out, the pane's arc, the window.
export type AttireSource = "pane" | "creature" | "arc" | "window";

export interface Outfit {
  readonly theme: Theme;
  readonly source: AttireSource;
  readonly arc?: string | undefined;
  // What was chosen at that rung: a theme's name, or `twin` for the light or dark counterpart of
  // what the pane would otherwise wear. None for the window's own theme.
  readonly choice?: string | undefined;
  readonly by?: string | undefined;
  // The keeper's hand is on this pane, whatever it now wears: a creature's choice does not show.
  readonly hand?: boolean | undefined;
  readonly trying?: boolean | undefined;
}

export interface CreatureTheme {
  readonly theme: string;
  readonly by?: string | undefined;
}

export type Turned =
  | { readonly outfit: Outfit; readonly from: Outfit }
  | { readonly refused: string };

export const notShownReasons = [
  "turned-off",
  "keepers-hand",
  "keeps-the-window",
  "no-twin",
  "no-such-theme",
] as const;

export type NotShown = (typeof notShownReasons)[number];

export interface Attire {
  outfit(paneId: PaneId): Outfit;
  worn(target: AttireTarget): string | undefined;
  wear(target: AttireTarget, name: string): string | undefined;
  undress(target: AttireTarget): void;
  preview(target: AttireTarget, name: string | undefined): string | undefined;
  arcOf(paneId: PaneId): string | undefined;
  dressable(paneId: PaneId): boolean;
  describe(target: AttireTarget): string;
}

// The keeper's one act on a pane, and what follows from it.
export interface KeeperHand {
  turnOver(paneId: PaneId): Turned;
  forget(paneId: PaneId): void;
  notShown(paneId: PaneId): NotShown | undefined;
}

export interface AttireOptions {
  readonly wardrobe: Wardrobe;
  readonly arcOf: (paneId: PaneId) => string | undefined;
  readonly dressable: (paneId: PaneId) => boolean;
  readonly titleOf: (paneId: PaneId) => string;
  readonly storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
  readonly storageKey: string;
  readonly arcTheme?: ((slug: string) => string | undefined) | undefined;
  readonly onArcWorn?: ((slug: string, theme: string | null) => Promise<void>) | undefined;
  readonly themeAsked?: ((paneId: PaneId) => CreatureTheme | undefined) | undefined;
  readonly creaturesMayChoose?: (() => boolean) | undefined;
  readonly shownHere?: ((paneId: PaneId) => boolean) | undefined;
  readonly onHisHand?: ((paneId: PaneId) => void) | undefined;
}

export interface AttireState {
  readonly version: 1;
  readonly arcs: Readonly<Record<string, string>>;
  readonly panes: Readonly<Record<PaneId, string>>;
}

export const attireStorageKey = (workspace: string): string => `keywork.attire:${workspace}`;

export const systemRefusal = `${systemThemeName} is a choice for the window · pick a theme by name`;

// The keeper's own theme on a pane, held against a creature's choice: what the pane would wear
// with no choice made for it.
export const ownLook = "own";

export const turnRefusals = {
  keepsTheWindow: (pane: string) => `${pane} keeps the window's theme.`,
  noTwin: ({ name, appearance }: Pick<Theme, "name" | "appearance">) =>
    `${name} has no ${appearance === "dark" ? "light" : "dark"} twin.`,
} as const;

export function createAttire(options: AttireOptions): Attire & KeeperHand {
  const { wardrobe } = options;
  const [choices, setChoices] = createStore<Choices>(rememberedChoices(options));
  const [previewing, setPreviewing] = createSignal<Preview>();
  const [chosenOver, setChosenOver] = createStore<Record<string, string | null>>({});
  const fittings = createMemo(() => new Map(wardrobe.fittings().map((fit) => [fit.name, fit])));

  const fit = (name: string): Theme | string =>
    name === systemThemeName ? systemRefusal : themeOrRefusal(fittings().get(name), name);
  const fitted = (name: string | undefined): Theme | undefined => {
    const theme = name === undefined ? undefined : fit(name);
    return typeof theme === "string" ? undefined : theme;
  };
  const previewed = (rung: Rung, key: string): string | undefined => {
    const shown = previewing();
    return shown !== undefined && covers(shown.target, rung, key) ? shown.name : undefined;
  };
  const arcChoice = (slug: string): string | undefined => {
    const recorded = options.arcTheme?.(slug);
    const superseded =
      recorded === undefined || chosenOver[slug] === recorded || fitted(recorded) === undefined;
    return superseded ? choices.arcs[slug] : recorded;
  };
  const recordOnServer = (slug: string, name: string | undefined): void => {
    setChosenOver(slug, options.arcTheme?.(slug) ?? null);
    options.onArcWorn?.(slug, name ?? null).catch(() => undefined);
  };

  const house = (): Outfit => ({ theme: wardrobe.wearing() ?? keyworkNight, source: "window" });
  const twinOf = (theme: Theme): Theme | undefined =>
    theme.pair === undefined ? undefined : fitted(theme.pair);
  const themeChosen = (choice: string, base: Theme): Theme | undefined =>
    choice === twinTheme ? twinOf(base) : fitted(choice);
  const withNoChoice = (paneId: PaneId): Outfit => {
    const arc = options.arcOf(paneId);
    if (arc === undefined) return house();
    const tried = previewed("arc", arc);
    const shared = fitted(tried ?? arcChoice(arc));
    if (shared === undefined) return house();
    return { theme: shared, source: "arc", arc, choice: shared.name, trying: tried !== undefined };
  };
  const shownHere = (paneId: PaneId): boolean =>
    options.creaturesMayChoose?.() !== false && options.shownHere?.(paneId) !== false;
  const themeAsked = (paneId: PaneId): CreatureTheme | undefined =>
    shownHere(paneId) ? options.themeAsked?.(paneId) : undefined;

  const outfit = memoizedPerPane((paneId): Outfit => {
    if (!options.dressable(paneId)) return house();
    const otherwise = withNoChoice(paneId);
    const tried = previewed("pane", paneId);
    const mine = tried ?? choices.panes[paneId];
    if (mine !== undefined) {
      const own = mine === ownLook ? undefined : themeChosen(mine, otherwise.theme);
      if (own === undefined) return { ...otherwise, hand: true };
      return { theme: own, source: "pane", choice: mine, hand: true, trying: tried !== undefined };
    }
    const asked = themeAsked(paneId);
    const theirs = asked === undefined ? undefined : themeChosen(asked.theme, otherwise.theme);
    if (asked === undefined || theirs === undefined) return otherwise;
    return { theme: theirs, source: "creature", choice: asked.theme, by: asked.by };
  });

  const whyNotShown = (paneId: PaneId): NotShown | undefined => {
    const asked = options.themeAsked?.(paneId);
    if (asked === undefined) return undefined;
    if (options.creaturesMayChoose?.() === false) return "turned-off";
    if (!options.dressable(paneId) || !shownHere(paneId)) return "keeps-the-window";
    if (choices.panes[paneId] !== undefined) return "keepers-hand";
    if (themeChosen(asked.theme, withNoChoice(paneId).theme) !== undefined) return undefined;
    return asked.theme === twinTheme ? "no-twin" : "no-such-theme";
  };

  const turnedFrom = (worn: Outfit, mine: string | undefined): string | { refused: string } => {
    if (worn.source === "creature" || mine === twinTheme) return ownLook;
    const twin = twinOf(worn.theme);
    if (twin === undefined) return { refused: turnRefusals.noTwin(worn.theme) };
    return worn.source === "pane" ? twin.name : twinTheme;
  };

  const refusalToDress = (target: Dressing, name: string): string | undefined => {
    const theme = fit(name);
    if (typeof theme === "string") return theme;
    if (target.kind === "pane" && !options.dressable(target.id))
      return `${describeTarget(target, options.titleOf)} always wears the window's theme`;
    if (target.kind === "panes" && !target.ids.some(options.dressable))
      return "none of these panes can wear a theme of their own";
    return undefined;
  };
  const dressable = (target: Dressing): Dressing =>
    target.kind === "panes" ? { kind: "panes", ids: target.ids.filter(options.dressable) } : target;
  const choose = (target: Dressing, name: string | undefined): void => {
    setChoices(produce((draft) => assign(draft, target, name)));
    persist(options, choices);
    if (target.kind === "arc") recordOnServer(target.slug, name);
  };
  const hisHandOn = (target: Dressing): void => {
    if (target.kind === "arc") return;
    for (const paneId of target.kind === "pane" ? [target.id] : target.ids)
      options.onHisHand?.(paneId);
  };
  const ownChoice = (paneId: PaneId): string | undefined => {
    const mine = choices.panes[paneId];
    if (mine === undefined || mine === ownLook) return undefined;
    return mine === twinTheme ? twinOf(withNoChoice(paneId).theme)?.name : mine;
  };
  const dropPreviewOn = (target: AttireTarget): void => {
    const shown = previewing();
    if (shown !== undefined && sameTarget(shown.target, target)) setPreviewing(undefined);
  };
  const dropPreview = (): void => {
    if (previewing()?.target.kind === "window") wardrobe.preview(undefined);
    setPreviewing(undefined);
  };

  return {
    outfit,
    worn: (target) => {
      switch (target.kind) {
        case "window":
          return wardrobe.worn();
        case "arc":
          return arcChoice(target.slug);
        case "pane":
          return ownChoice(target.id);
        case "panes":
          return commonChoice(target.ids.map(ownChoice));
      }
    },
    wear: (target, name) => {
      const refusal = target.kind === "window" ? wardrobe.wear(name) : refusalToDress(target, name);
      if (refusal !== undefined) return refusal;
      dropPreviewOn(target);
      if (target.kind === "window") return undefined;
      choose(dressable(target), name);
      hisHandOn(dressable(target));
      return undefined;
    },
    turnOver: (paneId) => {
      const pane: Dressing = { kind: "pane", id: paneId };
      if (!options.dressable(paneId))
        return { refused: turnRefusals.keepsTheWindow(describeTarget(pane, options.titleOf)) };
      const from = untrack(() => outfit(paneId));
      const next = turnedFrom(from, choices.panes[paneId]);
      if (typeof next !== "string") return next;
      dropPreviewOn(pane);
      choose(pane, next);
      options.onHisHand?.(paneId);
      return { outfit: untrack(() => outfit(paneId)), from };
    },
    forget: (paneId) => {
      if (choices.panes[paneId] !== undefined) choose({ kind: "pane", id: paneId }, undefined);
    },
    notShown: whyNotShown,
    undress: (target) => {
      if (target.kind === "window") return;
      dropPreviewOn(target);
      choose(target, undefined);
    },
    preview: (target, name) => {
      if (name === undefined) {
        dropPreview();
        return undefined;
      }
      const refusal =
        target.kind === "window" ? wardrobe.preview(name) : refusalToDress(target, name);
      if (refusal !== undefined) return refusal;
      if (target.kind !== "window" && previewing()?.target.kind === "window")
        wardrobe.preview(undefined);
      setPreviewing({ target, name });
      return undefined;
    },
    arcOf: options.arcOf,
    dressable: options.dressable,
    describe: (target) => describeTarget(target, options.titleOf),
  };
}

export function describeTarget(target: AttireTarget, titleOf: (paneId: PaneId) => string): string {
  switch (target.kind) {
    case "window":
      return "the window";
    case "arc":
      return `arc ${target.slug}`;
    case "pane":
      return `pane "${titleOf(target.id)}"`;
    case "panes":
      return `${target.ids.length} marked ${target.ids.length === 1 ? "pane" : "panes"}`;
  }
}

export function sameTarget(left: AttireTarget, right: AttireTarget): boolean {
  return targetKey(left) === targetKey(right);
}

type Dressing = Exclude<AttireTarget, { kind: "window" }>;
type Rung = "pane" | "arc";

interface Choices {
  arcs: Record<string, string>;
  panes: Record<PaneId, string>;
}

interface Preview {
  readonly target: AttireTarget;
  readonly name: string;
}

const attireStateSchema = z.object({
  version: z.literal(1),
  arcs: z.record(z.string(), z.string()),
  panes: z.record(z.string(), z.string()),
});

function rememberedChoices(options: AttireOptions): Choices {
  try {
    const stored = options.storage?.getItem(options.storageKey);
    const parsed = attireStateSchema.safeParse(stored == null ? undefined : JSON.parse(stored));
    return parsed.success ? { arcs: parsed.data.arcs, panes: parsed.data.panes } : emptyChoices();
  } catch {
    return emptyChoices();
  }
}

function emptyChoices(): Choices {
  return { arcs: {}, panes: {} };
}

function persist(options: AttireOptions, choices: Choices): void {
  const state: AttireState = { version: 1, arcs: { ...choices.arcs }, panes: { ...choices.panes } };
  try {
    options.storage?.setItem(options.storageKey, JSON.stringify(state));
  } catch {}
}

function assign(choices: Choices, target: Dressing, name: string | undefined): void {
  const [record, keys] =
    target.kind === "arc"
      ? [choices.arcs, [target.slug]]
      : [choices.panes, target.kind === "pane" ? [target.id] : target.ids];
  for (const key of keys) {
    if (name === undefined) delete record[key];
    else record[key] = name;
  }
}

function covers(target: AttireTarget, rung: Rung, key: string): boolean {
  switch (target.kind) {
    case "window":
      return false;
    case "arc":
      return rung === "arc" && target.slug === key;
    case "pane":
      return rung === "pane" && target.id === key;
    case "panes":
      return rung === "pane" && target.ids.includes(key);
  }
}

function targetKey(target: AttireTarget): string {
  switch (target.kind) {
    case "window":
      return "window";
    case "arc":
      return `arc:${target.slug}`;
    case "pane":
      return `pane:${target.id}`;
    case "panes":
      return `panes:${JSON.stringify([...target.ids].sort())}`;
  }
}

function commonChoice(choices: readonly (string | undefined)[]): string | undefined {
  const [first] = choices;
  return choices.every((choice) => choice === first) ? first : undefined;
}

function themeOrRefusal(fitting: Fitting | undefined, name: string): Theme | string {
  if (fitting === undefined) return `no theme is named "${name}"`;
  return "theme" in fitting ? fitting.theme : fitting.refusal;
}

function memoizedPerPane(resolve: (paneId: PaneId) => Outfit): (paneId: PaneId) => Outfit {
  const owner = getOwner();
  const memos = new Map<PaneId, Accessor<Outfit>>();
  const memoFor = (paneId: PaneId): Accessor<Outfit> =>
    runWithOwner(owner, () =>
      createMemo(() => resolve(paneId), undefined, { equals: sameOutfit }),
    ) ?? (() => resolve(paneId));
  return (paneId) => {
    const known = memos.get(paneId) ?? memoFor(paneId);
    memos.set(paneId, known);
    return known();
  };
}

function sameOutfit(left: Outfit, right: Outfit): boolean {
  return (
    left.theme === right.theme &&
    left.source === right.source &&
    left.arc === right.arc &&
    left.choice === right.choice &&
    left.by === right.by &&
    (left.hand === true) === (right.hand === true) &&
    (left.trying === true) === (right.trying === true)
  );
}
