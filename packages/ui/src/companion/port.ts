export type Tier = "interact" | "active" | "ambient" | "rest" | "hidden";

export type PresenceMode = "floating" | "tray" | "pane" | "notification";

export interface Presence {
  mode: PresenceMode | "off";
  window: "shown" | "tucked" | "none";
  reason: string;
}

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

// A press on the companion's creature: its latest work comes out of the companion, where it stands.
export interface CreaturePress {
  from: { x: number; y: number; width: number; height: number };
}

// The global key, pressed while the companion holds it and is showing. `focused`: whether the
// companion had the keyboard when it was pressed.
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

export interface ScreenBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SteadAsk {
  creature: string | undefined;
}

export interface SteadRequest extends SteadAsk {
  beside: ScreenBox;
}

export interface CompanionSnapshot {
  creature: CompanionCreature;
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
  residents?: readonly CompanionCreature[] | undefined;
  waiting?: number | undefined;
  team?: TeamSnapshot | undefined;
  steadOut?: boolean | undefined;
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

export const restingConditions: CompanionConditions = {
  ceiling: "ambient",
  onBattery: false,
  scale: 100,
  still: false,
  quiet: false,
  motion: "system",
  reducedTransparency: false,
  forcedColors: false,
  keyboardReachable: true,
  wantsMask: false,
};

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

export interface WakeupReport {
  count: number;
  tier: Tier;
}

export interface CompanionPort {
  onSnapshot(listener: (snapshot: CompanionSnapshot) => void): () => void;
  onConditions(listener: (conditions: CompanionConditions) => void): () => void;
  ready(): void;
  setInteractive(inside: boolean): void;
  sendMask(mask: HitMask): void;
  drag(delta: DragDelta): void;
  dragEnd(): void;
  nudge(step: NudgeStep): void;
  home(): void;
  openMenu(at: { x: number; y: number }): void;
  open(threadId: string | undefined): void;
  answer(request: AnswerRequest): void;
  reportWakeups(report: WakeupReport): void;
  choose(creature: string): void;
  hatch(): void;
  askForStead(ask: SteadAsk): void;
  release(): void;
  onSteadKey(listener: () => void): () => void;
  pressItem?(id: string): void;
  // A press or Enter on the creature, where the feed drives the companion: its latest work comes
  // out of it, or, with nothing ready, the line to talk to it opens.
  pressCreature?(): void;
  // The line to talk to the creature showing: asked for by its key, opened once the window has
  // the keyboard, closed when he leaves it, and what he sent on it.
  talk?(): void;
  onTalk?(listener: () => void): () => void;
  talkClosed?(): void;
  say?(text: string): void;
  // He is with the companion or has left it. Who stands and what the bubble shows do not change
  // by themselves while he is.
  hold?(hold: CompanionHold): void;
}

export interface CompanionPreferences {
  version: 1;
  enabled: boolean;
  optInOffered: boolean;
  mode: PresenceMode;
  hidden: boolean;
  still: boolean;
  quiet: boolean;
  onlyWhileBusy: boolean;
  size: number;
  shortcut: string | null;
  creature: string | null;
  staysAs: string | null;
  motion: MotionChoice;
  positions: Record<string, unknown>;
  selfTest?: { result: "clear" | "opaque" | "unknown"; gpu: string; at: string } | undefined;
}

export type PreferencePatch = Partial<Omit<CompanionPreferences, "version">>;

export interface CompanionHost {
  publish(snapshot: CompanionSnapshot): void;
  preferences(): Promise<CompanionPreferences>;
  setPreferences(patch: PreferencePatch): Promise<CompanionPreferences>;
  presence(): Promise<Presence>;
  show(): Promise<void>;
  hide(): Promise<void>;
  onPresenceChanged(listener: (presence: Presence) => void): () => void;
  onAnswerRequested(listener: (request: AnswerRequest) => void): () => void;
  onOpenRequested(listener: (threadId: string | undefined) => void): () => void;
  onSettingsRequested(listener: () => void): () => void;
  onSwitchRequested(listener: (creature: string) => void): () => void;
  askForStead(ask: SteadAsk): void;
  takeKeyboardBack(): Promise<void>;
  steadPutAway(tookTheKeyboard: boolean): void;
  onChooseRequested(listener: (creature: string) => void): () => void;
  onHatchRequested(listener: () => void): () => void;
  onSteadRequested(listener: (request: SteadRequest) => void): () => void;
  onItemPressed?(listener: (press: ItemPress) => void): () => void;
  onSummoned?(listener: (summoned: Summoned) => void): () => void;
  summonAsBefore?(focused: boolean): void;
  onCreaturePressed?(listener: (press: CreaturePress) => void): () => void;
  talkLine?(): void;
  onSayRequested?(listener: (text: string) => void): () => void;
  onHeld?(listener: (hold: CompanionHold) => void): () => void;
}

export const companionGlobal = "companionPort";

export function companionPortFromWindow(): CompanionPort | undefined {
  const candidate = (globalThis as Record<string, unknown>)[companionGlobal];
  return isCompanionPort(candidate) ? candidate : undefined;
}

export function companionPageRequested(
  location: Pick<Location, "search"> = window.location,
): boolean {
  return new URLSearchParams(location.search).has("companion");
}

function isCompanionPort(candidate: unknown): candidate is CompanionPort {
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    "onSnapshot" in candidate &&
    "setInteractive" in candidate &&
    "drag" in candidate
  );
}
