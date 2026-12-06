export const companionChannels = {
  publish: "companion:publish",
  preferences: "companion:preferences",
  setPreferences: "companion:set-preferences",
  presence: "companion:presence",
  presenceChanged: "companion:presence-changed",
  show: "companion:show",
  hide: "companion:hide",
  answerRequested: "companion:answer-requested",
  openRequested: "companion:open-requested",
  settingsRequested: "companion:settings-requested",
  switchRequested: "companion:switch-requested",
  snapshot: "companion:snapshot",
  conditions: "companion:conditions",
  ready: "companion:ready",
  interactive: "companion:interactive",
  mask: "companion:mask",
  drag: "companion:drag",
  dragEnd: "companion:drag-end",
  nudge: "companion:nudge",
  home: "companion:home",
  menu: "companion:menu",
  open: "companion:open",
  answer: "companion:answer",
  wakeups: "companion:wakeups",
  choose: "companion:choose",
  chooseRequested: "companion:choose-requested",
  hatch: "companion:hatch",
  hatchRequested: "companion:hatch-requested",
  stead: "companion:stead-ask",
  steadRequested: "companion:stead-requested",
  steadAway: "companion:stead-away",
  steadGone: "companion:stead-gone",
  steadKey: "companion:stead-key",
  release: "companion:release",
  pressItem: "companion:press-item",
  itemPressed: "companion:item-pressed",
  summoned: "companion:summoned",
  summonAsBefore: "companion:summon-as-before",
  pressCreature: "companion:press-creature",
  creaturePressed: "companion:creature-pressed",
  talk: "companion:talk",
  talkLine: "companion:talk-line",
  talkOpened: "companion:talk-opened",
  talkClosed: "companion:talk-closed",
  say: "companion:say",
  sayRequested: "companion:say-requested",
  hold: "companion:hold",
  held: "companion:held",
} as const;

export type PresenceMode = "floating" | "tray" | "pane" | "notification";

export type WindowStanding = "shown" | "tucked" | "none";

export interface Presence {
  mode: PresenceMode | "off";
  window: WindowStanding;
  reason: string;
}

export type Tier = "interact" | "active" | "ambient" | "rest" | "hidden";

export type MotionChoice = "system" | "reduce" | "full";

export type SemanticState = "porch" | "blocked" | "back" | "working" | "paused" | "idle";

export type WorkTool = "bash" | "read" | "edit" | undefined;

export type AnswerPick = "approve" | "once" | "session" | "workspace" | "deny";

export interface NeedsYouBubble {
  title: string;
  line: string;
  callId: string | undefined;
  answers: readonly AnswerPick[];
  accept?: ChoreAccept | undefined;
  overturn?: OverturnOffer | undefined;
  // How many more need him than this one; absent when none do.
  more?: number | undefined;
}

// The feed's newest item about any creature, as the companion's bubble shows it: what needs him
// stays until answered; anything else passes. `arrival` changes each time it arrives again, and
// `arrivedAt` says when, by this machine's clock, so a companion that comes back later does not
// pass it again.
export interface CompanionItem {
  id: string;
  // Whose item it is, by slug.
  creature?: string | undefined;
  arrival: string;
  arrivedAt?: number | undefined;
  title: string;
  line: string;
  needsYou: boolean;
  callId: string | undefined;
  answers: readonly AnswerPick[];
  accept?: ChoreAccept | undefined;
  // How many more need him than this one; absent when none do.
  more?: number | undefined;
}

// A press on the companion's item: its windows come out of the companion, where it stands.
export interface ItemPress {
  id: string;
  from: { x: number; y: number; width: number; height: number };
}

// A press on the companion's creature. Only the console's page knows the feed: it sets out the
// creature's latest work from where the companion stands, or, with nothing ready, asks for the
// line to talk to it.
export interface CreaturePress {
  from: { x: number; y: number; width: number; height: number };
}

// The global key, pressed while the companion holds it and is showing: the console goes to what
// needs him first, as the small stead does, and hands back to the key's old way when there is
// nothing to open there. `focused` is whether the companion had the keyboard when it was pressed.
export interface Summoned {
  from: { x: number; y: number; width: number; height: number };
  focused: boolean;
}

// He is with the companion: his pointer on it, the keyboard in it, a drag, the talk line or an
// answer's why. `item` is the feed item its bubble shows him then, and `needsYou` whether that is
// one that needs him.
export interface CompanionHold {
  held: boolean;
  item?: string | undefined;
  needsYou?: boolean | undefined;
}

export interface ChoreAccept {
  creature: string;
  routineId: string;
  digest: string;
}

export interface OverturnOffer {
  recordId: string;
}

export interface HeldDecision {
  recordId: string;
  sessionId: string;
  title: string;
  tool: string;
  ruleClass: string;
}

export interface HeldChoreNeed {
  creature: string;
  routineId: string;
  line: string;
  reason: string;
  digest: string | undefined;
}

export interface CompanionCreature {
  name: string;
  hueStop: number | undefined;
  slug?: string | undefined;
  skin?: string | undefined;
}

export type TeamDoing = "work" | "porch" | "walk" | "wait" | "nap" | "idle" | "blocked" | "sit";

export interface TeamMember {
  slug: string;
  name: string;
  skin: string | undefined;
  identity: number;
  order: number;
  doing: TeamDoing;
  telling: string;
  threadId: string | undefined;
  first: boolean;
}

export interface TeamSnapshot {
  kit: string;
  pitch: number;
  members: readonly TeamMember[];
}

export interface SteadAsk {
  creature: string | undefined;
}

export interface SteadRequest extends SteadAsk {
  beside: { x: number; y: number; width: number; height: number };
}

export interface CompanionSnapshot {
  creature: CompanionCreature;
  residents?: readonly CompanionCreature[] | undefined;
  team?: TeamSnapshot | undefined;
  steadOut?: boolean | undefined;
  state: SemanticState;
  stateLabel: string;
  activeThreads: number;
  finishedUnseen: number;
  threadId: string | undefined;
  tool: WorkTool;
  needsYou: NeedsYouBubble | undefined;
  heldChore?: HeldChoreNeed | undefined;
  decided?: HeldDecision | undefined;
  crate?: boolean | undefined;
  waiting?: number | undefined;
  // Where the feed drives the bubble: its item, or null with nothing to show.
  item?: CompanionItem | null | undefined;
  // The creature the companion stays as; absent while it is whoever needs him.
  staysAs?: string | undefined;
}

export interface CompanionConditions {
  ceiling: Tier;
  onBattery: boolean;
  scale: number;
  still: boolean;
  quiet: boolean;
  motion: MotionChoice;
  reducedTransparency: boolean;
  forcedColors: boolean;
  keyboardReachable: boolean;
  wantsMask: boolean;
}

export interface HitMask {
  width: number;
  height: number;
  bits: Uint8Array;
}

export interface DragDelta {
  dx: number;
  dy: number;
}

export interface NudgeStep {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
}

export interface MenuRequest {
  x: number;
  y: number;
}

export type AnswerReason = "unsafe" | "not-now" | "other";

export interface AnswerRequest {
  callId: string;
  pick: AnswerPick;
  item?: string | undefined;
  reason?: AnswerReason | undefined;
  note?: string | undefined;
  accept?: ChoreAccept | undefined;
  overturn?: OverturnOffer | undefined;
}

export const consoleGlobal = "keyworkHost";

export const companionGlobal = "companionPort";
