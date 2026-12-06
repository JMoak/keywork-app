import type { ProductProfile } from "@keywork-app/product";
import { createSignal } from "solid-js";
import type { AppAction } from "../keys/actions.ts";
import type { PaneId, Rect, Screen } from "../layout/index.ts";
import type { PaneKind } from "../panes/index.ts";
import type { GroundKept } from "../surfaces/outside/ground.ts";
import { type HubTab, hubTabsHeight } from "./conversation-hub.ts";
import type { PaneSlot } from "./tiler.ts";

// How the stead stands when it has the screen: one picture, the town as the ground with the
// conversation and the feed over it, or the tiles it stood in before.
export type FrontLayout = "ground" | "tiles";

export const frontLayouts: readonly FrontLayout[] = ["ground", "tiles"];

export interface FrontPreference {
  layout(): FrontLayout;
  choose(layout: FrontLayout): void;
}

export const frontToggleActionId = "front.layout";

export const frontToggleAction: AppAction = {
  chords: "none",
  help: "the stead in front: the town as the ground, or the tiles it stood in before",
  command: {
    name: "front",
    label: "the town as the ground, or tiles",
    aliases: ["ground", "town-as-ground"],
    description:
      "switch how the stead stands when it has the screen: the town as the ground with the conversation and the feed over it, or the tiles it stood in before",
  },
  invoke: (target) => target.toggleFrontLayout?.(),
};

export const homeActionId = "home.go";

export const homeAction: AppAction = {
  chords: "leader shift+0",
  help: "back home from a project: the project keeps running",
  command: {
    name: "home",
    label: "back home",
    aliases: ["go-home", "close-project", "leave-project"],
    description:
      "close this project and go back to the stead's home as you left it; work running in the project goes on",
  },
  invoke: (target) => target.goHome?.(),
};

export const homeWords = {
  already: "This is home already.",
  none: "This console has no home to go back to.",
  mark: "back home · the project keeps running",
} as const;

export const frontWords = {
  ground: "The town is the ground: the conversation and the feed stand over it.",
  tiles: "Tiles again. front in the palette brings the town back as the ground.",
  notHere: "The town is the ground only at home; a project keeps its tiles.",
  townStays: "The town is the ground here and stays. front in the palette brings the tiles back.",
  talkStays: "The conversation in the middle stays. Choose another creature to talk with another.",
  arranges:
    "Things stand over the town by themselves here. front in the palette brings tiles back.",
} as const;

// Where the things that left the screen went, named beside the leader while it is held.
export const leaderLegendActs: readonly (readonly [action: string, word: string])[] = [
  ["stead.summon", "the town"],
  ["tree.summon", "sessions"],
  ["yard.rail", "what was shown"],
  ["terminal.summon", "a shell"],
  ["memory.summon", "memory"],
  ["pane.close", "close"],
];

// Sizes of the picture that are settings, not rules: a ruling changes one line.
export const frontLook = {
  holdsFromPx: 1200,
  edgePx: 16,
  gapPx: 20,
  handBandPx: 56,
  quietLinePx: 40,
  feed: { share: 0.2, leastPx: 280, mostPx: 312 },
  conversation: { share: 0.33, leastPx: 420, mostPx: 660 },
  rows: { shown: 3, heightPx: 104, mostWidthPx: 400 },
  beside: { leastWidthPx: 360, mostWidthPx: 720, heightShare: 0.46, leastHeightPx: 300 },
  foot: { share: 0.45, leastPx: 260, mostPx: 480 },
} as const;

export function frontStorageKey(profile: Pick<ProductProfile, "id">): string {
  return `${profile.id}.front`;
}

export function createFrontPreference(
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
  profile: Pick<ProductProfile, "id" | "startup">,
): FrontPreference {
  const key = frontStorageKey(profile);
  const [layout, setLayout] = createSignal(layoutOf(storage?.getItem(key)) ?? ownLayoutOf(profile));
  return {
    layout,
    choose: (chosen) => {
      setLayout(chosen);
      storage?.setItem(key, chosen);
    },
  };
}

// The creature whose conversation stands in the middle of the ground: the one last chosen, kept
// across launches, and each creature's own conversation once it is known.
export interface ChosenCreature {
  creature(): string | undefined;
  choose(creature: string): void;
  own(creature: string, conversation: string): void;
  isOwnConversation(session: string): boolean;
}

export function chosenCreatureKey(profile: Pick<ProductProfile, "id">, workspace: string): string {
  return `${profile.id}.chosen:${workspace}`;
}

export function createChosenCreature(
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
  key: string,
): ChosenCreature {
  const [creature, setCreature] = createSignal(storage?.getItem(key) ?? undefined);
  const conversations = new Map<string, string>();
  return {
    creature,
    choose: (chosen) => {
      if (chosen === creature()) return;
      setCreature(chosen);
      storage?.setItem(key, chosen);
    },
    own: (chosen, conversation) => void conversations.set(chosen, conversation),
    isOwnConversation: (session) => [...conversations.values()].includes(session),
  };
}

export function ownLayoutOf(profile: Pick<ProductProfile, "startup">): FrontLayout {
  return profile.startup === "creature" ? "ground" : "tiles";
}

// The town is the ground where the creatures live: the home's own console under a profile that
// starts with the creature. An open project keeps its tiles.
export function standsOnTheGround(
  profile: Pick<ProductProfile, "startup">,
  home: boolean,
  layout: FrontLayout,
): boolean {
  return profile.startup === "creature" && home && layout === "ground";
}

export interface GroundSeats {
  readonly town: Rect;
  readonly conversation: Rect;
  readonly feed: Rect | undefined;
  readonly rows: Rect | undefined;
  readonly beside: Rect;
}

// Where each region stands in a console of this size. The feed keeps the right edge, the
// conversation stands beside it, and the town has the rest of the ground. Below the width the
// picture holds at, the feed gives way first: it becomes a few rows under the town.
export function groundSeats(screen: Screen): GroundSeats {
  const { edgePx: edge, gapPx: gap } = frontLook;
  const holds = screen.width >= frontLook.holdsFromPx;
  const feedWidth = lengthBy(frontLook.feed, screen.width);
  const feed: Rect | undefined = holds
    ? {
        x: screen.width - edge - feedWidth,
        y: edge,
        width: feedWidth,
        height: Math.max(0, screen.height - 2 * edge),
      }
    : undefined;
  const talkRight = feed === undefined ? screen.width - edge : feed.x - gap;
  const talkWidth = Math.min(
    lengthBy(frontLook.conversation, screen.width),
    Math.max(0, talkRight - edge),
  );
  const conversation: Rect = {
    x: talkRight - talkWidth,
    y: 0,
    width: talkWidth,
    height: screen.height,
  };
  const townWidth = Math.max(0, conversation.x - gap);
  const rows = feed === undefined ? rowsUnder(townWidth, screen.height) : undefined;
  const town: Rect = {
    x: 0,
    y: 0,
    width: townWidth,
    height: rows === undefined ? screen.height : rows.y,
  };
  return { town, conversation, feed, rows, beside: besideSeat(conversation, screen) };
}

export interface TownStands {
  readonly tabbed?: boolean | undefined;
  readonly windowsOver?: boolean | undefined;
}

// The room the town is drawn in: its seat, less the band its controls stand in, and less the
// thing that stands beside the conversation while there is one, with the tabs naming what else
// waits for that seat, so the creatures stay in view. While windows stand over the ground the town
// keeps to the foot of that room, below them.
export function townRoom(seats: GroundSeats, besideTaken: boolean, stands: TownStands = {}): Rect {
  const bottom = floorOf(seats, besideTaken, stands.tabbed === true) - frontLook.handBandPx;
  const whole = { ...seats.town, height: Math.max(0, bottom - seats.town.y) };
  if (stands.windowsOver !== true) return whole;
  const height = Math.min(whole.height, lengthBy(frontLook.foot, seats.town.height));
  return { ...whole, y: bottom - height, height };
}

// What the ground keeps in sight while windows stand over it, on the console's stage: the
// conversation and the feed they are seated beside, whatever stands beside the conversation, the
// one quiet line along the top, and the town's foot with its controls, down to the floor.
export function groundKept(
  seats: GroundSeats,
  besideTaken: boolean,
  screen: Screen,
  tabbed = false,
): GroundKept {
  const { conversation, feed, rows, beside, town } = seats;
  const foot = townRoom(seats, besideTaken, { tabbed, windowsOver: true });
  const besideReach = tabbed
    ? { ...beside, y: beside.y - hubTabsHeight, height: beside.height + hubTabsHeight }
    : beside;
  return {
    hub: feed === undefined ? conversation : spannedBy(conversation, feed),
    keepFree: [
      conversation,
      ...(feed === undefined ? [] : [feed]),
      ...(feed === undefined && rows !== undefined ? [rows] : []),
      ...(besideTaken ? [besideReach] : []),
      { x: town.x, y: town.y, width: town.width, height: frontLook.quietLinePx },
    ],
    foot: { x: town.x, y: foot.y, width: town.width, height: Math.max(0, screen.height - foot.y) },
  };
}

function floorOf(seats: GroundSeats, besideTaken: boolean, tabbed: boolean): number {
  if (!besideTaken) return seats.town.y + seats.town.height;
  return seats.beside.y - frontLook.gapPx - (tabbed ? hubTabsHeight : 0);
}

// What has a seat of its own on the ground, so opening it never sets it out as a window: the town,
// the conversation, and what a creature set out, which its own rules place.
export function hasItsOwnSeatOnTheGround(kind: PaneKind): boolean {
  return kind === "stead" || kind === "conversation" || kind === "setting";
}

export type GroundSeat = "ground" | "conversation" | "beside";

export interface GroundStanding {
  readonly slots: readonly PaneSlot[];
  readonly seatOf: ReadonlyMap<PaneId, GroundSeat>;
  readonly tabs: readonly HubTab[];
  readonly tabsAt: Rect | undefined;
}

// Which pane stands where: the town under everything, the conversation last chosen in its seat,
// and at most one other thing beside it, the one he is in or was in last. While more than one
// thing waits for that seat, a row of tabs over it names each, so none rests out of reach. They
// are listed from the top down, the order a press is answered in.
export function groundStanding(
  slots: readonly PaneSlot[],
  screen: Screen,
  conversation: PaneId | undefined,
  recent: readonly PaneId[] = [],
): GroundStanding {
  const seats = groundSeats(screen);
  const town = slots.find((slot) => slot.spec.kind === "stead");
  const talk =
    slots.find((slot) => slot.id === conversation && slot.spec.kind === "conversation") ??
    slots.find((slot) => slot.spec.kind === "conversation");
  const others = slots.filter((slot) => slot !== town && slot !== talk);
  const beside =
    others.find((slot) => slot.focused) ??
    recent.flatMap((id) => others.find((slot) => slot.id === id) ?? [])[0] ??
    others.at(-1);
  const tabbed = others.length > 1;
  const tabsAt: Rect | undefined = tabbed
    ? { ...seats.beside, y: seats.beside.y - hubTabsHeight, height: hubTabsHeight }
    : undefined;
  const whole: Rect = { x: 0, y: 0, width: screen.width, height: screen.height };
  const standing: [PaneSlot | undefined, Rect, GroundSeat][] = [
    [beside, seats.beside, "beside"],
    [talk, seats.conversation, "conversation"],
    [town, whole, "ground"],
  ];
  const seated = standing.flatMap(([slot, rect, seat]) =>
    slot === undefined ? [] : [{ slot: { ...slot, rect }, seat }],
  );
  return {
    slots: seated.map(({ slot }) => slot),
    seatOf: new Map(seated.map(({ slot, seat }) => [slot.id, seat])),
    tabs: tabbed ? others.map((slot) => ({ id: slot.id, active: slot === beside })) : [],
    tabsAt,
  };
}

function lengthBy(
  size: { readonly share: number; readonly leastPx: number; readonly mostPx: number },
  across: number,
): number {
  return Math.round(Math.min(size.mostPx, Math.max(size.leastPx, across * size.share)));
}

function spannedBy(one: Rect, other: Rect): Rect {
  const x = Math.min(one.x, other.x);
  const y = Math.min(one.y, other.y);
  return {
    x,
    y,
    width: Math.max(one.x + one.width, other.x + other.width) - x,
    height: Math.max(one.y + one.height, other.y + other.height) - y,
  };
}

function rowsUnder(townWidth: number, height: number): Rect | undefined {
  const { edgePx: edge } = frontLook;
  const { heightPx, mostWidthPx } = frontLook.rows;
  const width = Math.min(mostWidthPx, townWidth - 2 * edge);
  if (width < 200 || height < heightPx * 3) return undefined;
  return {
    x: Math.round((townWidth - width) / 2),
    y: height - edge - heightPx,
    width,
    height: heightPx,
  };
}

function besideSeat(conversation: Rect, screen: Screen): Rect {
  const { edgePx: edge, gapPx: gap } = frontLook;
  const { leastWidthPx, mostWidthPx, heightShare, leastHeightPx } = frontLook.beside;
  const room = conversation.x - gap - edge;
  const width = Math.max(Math.min(leastWidthPx, room), Math.min(mostWidthPx, room));
  const height = Math.min(
    screen.height - 2 * edge,
    Math.max(leastHeightPx, Math.round(screen.height * heightShare)),
  );
  return {
    x: conversation.x - gap - width,
    y: screen.height - edge - height,
    width: Math.max(0, width),
    height: Math.max(0, height),
  };
}

function layoutOf(word: string | null | undefined): FrontLayout | undefined {
  return frontLayouts.find((layout) => layout === word);
}
