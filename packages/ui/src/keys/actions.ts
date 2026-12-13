import { topBarChoices } from "../chrome/top-bar-mode.ts";
import {
  companionSteadAction,
  companionSteadActionId,
  companionSwitchAction,
  companionSwitchActionId,
} from "../companion/floating.ts";
import { companionToggleAction, companionToggleActionId } from "../companion/switch.tsx";
import {
  feedFocusAction,
  feedFocusActionId,
  feedNeedsAction,
  feedNeedsActionId,
} from "../feed/actions.ts";
import type { Direction } from "../layout/geometry.ts";
import type { DockSide } from "../layout/index.ts";
import { onboardingAction, onboardingActionId } from "../onboarding/index.tsx";
import type { AskPick } from "../page/ask-card.tsx";
import { keyboardOwners, type PaneKind, paneActions } from "../panes/index.ts";
import type { ActionCommand } from "../panes/registry.ts";
import {
  frontToggleAction,
  frontToggleActionId,
  homeAction,
  homeActionId,
} from "../shell/front.ts";
import {
  creatureThemesAction,
  creatureThemesActionId,
  turnOverAction,
  turnOverActionId,
} from "../shell/window-themes.ts";
import { smallSteadToggleAction, smallSteadToggleActionId } from "../small-stead/switch.ts";
import {
  consoleRoomAction,
  consoleRoomActionId,
  type OutsideHandlers,
  outsideActions,
} from "../surfaces/actions.ts";
import {
  type TrailStep,
  yardLeafwardAction,
  yardLeafwardActionId,
  yardRailAction,
  yardRailActionId,
  yardRootwardAction,
  yardRootwardActionId,
  yardToggleAction,
  yardToggleActionId,
  yardTrailAction,
  yardTrailActionId,
} from "../yard/actions.ts";
import { type BindingSpec, everyPane } from "./keymap.ts";

export type FocusContext = "pane" | "composer" | "overlay";

export interface ActionTarget extends OutsideHandlers {
  requestOnboarding(): void;
  toggleCompanion(): void;
  switchCompanion(creature: string | undefined): void;
  toggleCompanionStead(): void;
  toggleSmallStead?(): void;
  toggleFrontLayout?(): void;
  goHome?(): void;
  closePane(): void;
  zoomPane(): void;
  floatPane(): void;
  shelvePane(): void;
  returnFromShelf(): void;
  pinPane(): void;
  toggleConsoleRoom(): void;
  focusAcrossLayers(): void;
  rotatePane(): void;
  focusToward(direction: Direction): void;
  focusOrdinal(ordinal: number): void;
  movePane(direction: Direction): void;
  cyclePane(): void;
  dockPane(side: DockSide): void;
  resizeDock(delta: number): void;
  resizePane(delta: number): void;
  summon(kind: PaneKind, argument?: string): void;
  paneAction(action: string, argument?: string): void;
  openPaneCommands(): void;
  answerAsk(pick: AskPick): void;
  toggleQuiet(): void;
  toggleHelp(): void;
  openPalette(initialQuery?: string): void;
  trustWorkspace(): void;
  toggleMark(): void;
  clearMarks(): void;
  turnOverPane?(): void;
  toggleCreatureThemes?(): void;
  nextNeedsYou(): void;
  returnFromNeedsYou(): void;
  toggleNeedsYouStrip(): void;
  switchTopBar(mode: string | undefined): void;
  focusYardRail(): void;
  focusFeed(): void;
  goToNeedingOnFeed(): void;
  toggleYard(): void;
  toggleYardTrail(): void;
  walkYardTrail(step: TrailStep): void;
}

export interface AppAction {
  readonly chords: BindingSpec;
  readonly help: string;
  readonly hotPath?: true;
  readonly chains?: true;
  readonly scope?: PaneKind;
  readonly inEveryPane?: true;
  readonly command?: ActionCommand;
  readonly invoke: (target: ActionTarget, argument?: string) => void;
}

export const coreActions: Record<string, AppAction> = {
  [onboardingActionId]: onboardingAction,
  [companionToggleActionId]: companionToggleAction,
  [companionSwitchActionId]: companionSwitchAction,
  [companionSteadActionId]: companionSteadAction,
  [feedFocusActionId]: feedFocusAction,
  [feedNeedsActionId]: feedNeedsAction,
  [smallSteadToggleActionId]: smallSteadToggleAction,
  [frontToggleActionId]: frontToggleAction,
  [homeActionId]: homeAction,
  [yardRailActionId]: yardRailAction,
  [yardToggleActionId]: yardToggleAction,
  [yardTrailActionId]: yardTrailAction,
  [yardRootwardActionId]: yardRootwardAction,
  [yardLeafwardActionId]: yardLeafwardAction,
  "pane.close": {
    chords: "leader x",
    help: "close focused pane",
    invoke: (target) => target.closePane(),
    command: { name: "exit", description: "close this pane", aliases: ["close"] },
  },
  "pane.zoom": {
    chains: true,
    chords: ["leader z", "alt+z"],
    help: "zoom pane (toggle)",
    hotPath: true,
    invoke: (target) => target.zoomPane(),
    command: { name: "zoom", description: "zoom the focused pane" },
  },
  "pane.float": {
    chords: "leader space",
    help: "float this pane over the tiling (toggle)",
    invoke: (target) => target.floatPane(),
    command: {
      name: "float-pane",
      description: "lift this pane to float over the tiling; again settles it where it sat",
      aliases: ["lift", "settle"],
    },
  },
  ...outsideActions((target) => target),
  [consoleRoomActionId]: consoleRoomAction,
  "focus.layer": {
    chords: "leader tab",
    help: "step between the tiling and what floats",
    invoke: (target) => target.focusAcrossLayers(),
    command: {
      name: "float-next",
      description: "step from the tiling through each floating pane and back",
    },
  },
  "pane.shelve": {
    chords: "leader -",
    help: "shelve this pane: out of the way, still running",
    invoke: (target) => target.shelvePane(),
    command: {
      name: "shelve",
      description: "put this pane on the shelf; it keeps running and keeps its place",
    },
  },
  "pane.unshelve": {
    chords: "leader =",
    help: "bring back the last pane from the shelf",
    invoke: (target) => target.returnFromShelf(),
    command: {
      name: "unshelve",
      description: "bring the last pane to leave for the shelf back where it sat",
    },
  },
  "pane.pin": {
    chords: "leader '",
    help: "pin this pane: the last to leave when room runs out",
    invoke: (target) => target.pinPane(),
    command: {
      name: "pin",
      description: "keep this pane on the stage when room runs out; again unpins it",
    },
  },
  "pane.rotate": {
    chains: true,
    chords: "leader r",
    help: "rotate the split around this pane",
    invoke: (target) => target.rotatePane(),
    command: { name: "rotate", description: "rotate the split around the focused pane" },
  },
  "focus.left": {
    chains: true,
    chords: ["leader h", "leader left"],
    help: "focus left",
    invoke: (target) => target.focusToward("left"),
    command: { name: "move-left", description: "focus the pane to the left" },
  },
  "focus.down": {
    chains: true,
    chords: ["leader j", "leader down"],
    help: "focus down",
    invoke: (target) => target.focusToward("down"),
    command: { name: "move-down", description: "focus the pane below" },
  },
  "focus.up": {
    chains: true,
    chords: ["leader k", "leader up"],
    help: "focus up",
    invoke: (target) => target.focusToward("up"),
    command: { name: "move-up", description: "focus the pane above" },
  },
  "focus.right": {
    chains: true,
    chords: ["leader l", "leader right"],
    help: "focus right",
    invoke: (target) => target.focusToward("right"),
    command: { name: "move-right", description: "focus the pane to the right" },
  },
  ...ordinalActions(),
  "move.left": {
    chains: true,
    chords: "leader shift+h",
    help: "move pane left",
    invoke: (target) => target.movePane("left"),
    command: { name: "push-left", description: "move this pane left" },
  },
  "move.down": {
    chains: true,
    chords: "leader shift+j",
    help: "move pane down",
    invoke: (target) => target.movePane("down"),
    command: { name: "push-down", description: "move this pane down" },
  },
  "move.up": {
    chains: true,
    chords: "leader shift+k",
    help: "move pane up",
    invoke: (target) => target.movePane("up"),
    command: { name: "push-up", description: "move this pane up" },
  },
  "move.right": {
    chains: true,
    chords: "leader shift+l",
    help: "move pane right",
    invoke: (target) => target.movePane("right"),
    command: { name: "push-right", description: "move this pane right" },
  },
  "dock.cycle": {
    chains: true,
    chords: "leader c",
    help: "cycle pane main → left → right",
    invoke: (target) => target.cyclePane(),
    command: {
      name: "dock-cycle",
      description: "move this pane to its next home",
      aliases: ["cycle"],
    },
  },
  "dock.left": {
    chains: true,
    chords: "leader d",
    help: "dock pane left",
    invoke: (target) => target.dockPane("left"),
    command: { name: "dock-left", description: "dock this pane to the left edge" },
  },
  "dock.right": {
    chains: true,
    chords: "leader shift+d",
    help: "dock pane right",
    invoke: (target) => target.dockPane("right"),
    command: { name: "dock-right", description: "dock this pane to the right edge" },
  },
  "dock.grow": {
    chains: true,
    chords: "leader .",
    help: "widen this pane's dock",
    invoke: (target) => target.resizeDock(0.05),
    command: { name: "dock-wider", description: "widen this pane's dock" },
  },
  "dock.shrink": {
    chains: true,
    chords: "leader ,",
    help: "narrow this pane's dock",
    invoke: (target) => target.resizeDock(-0.05),
    command: { name: "dock-narrower", description: "narrow this pane's dock" },
  },
  "pane.grow": {
    chains: true,
    chords: "leader shift+.",
    help: "grow the focused pane",
    invoke: (target) => target.resizePane(0.05),
    command: { name: "grow", description: "grow the focused pane" },
  },
  "pane.shrink": {
    chains: true,
    chords: "leader shift+,",
    help: "shrink the focused pane",
    invoke: (target) => target.resizePane(-0.05),
    command: { name: "shrink", description: "shrink the focused pane" },
  },
  "ask.approve": {
    chords: "ctrl+y",
    help: "approve the pending ask once · redo while typing when none waits",
    hotPath: true,
    invoke: (target) => target.answerAsk("approve"),
    command: {
      name: "approve",
      description: "approve the pending tool call this one time",
    },
  },
  "ask.once": {
    chords: "alt+o",
    help: "approve the pending ask once",
    hotPath: true,
    invoke: (target) => target.answerAsk("once"),
    command: {
      name: "approve-once",
      description: "approve the pending tool call this one time",
    },
  },
  "ask.session": {
    chords: "alt+s",
    help: "approve the pending ask for this session",
    hotPath: true,
    invoke: (target) => target.answerAsk("session"),
    command: {
      name: "approve-session",
      description: "approve the pending tool call and its rules for this session",
    },
  },
  "ask.workspace": {
    chords: "alt+w",
    help: "approve the pending ask for this workspace",
    hotPath: true,
    invoke: (target) => target.answerAsk("workspace"),
    command: {
      name: "approve-workspace",
      description: "approve the pending tool call and its rules for this workspace",
    },
  },
  "ask.deny": {
    chords: "ctrl+n",
    help: "deny the pending ask · then u unsafe, n not now, o other",
    hotPath: true,
    invoke: (target) => target.answerAsk("deny"),
    command: {
      name: "deny",
      description: "deny the pending tool call; the next key says why: unsafe, not now or other",
    },
  },
  "session.quiet": {
    chords: "leader shift+s",
    help: "quiet: let this session run (toggle)",
    invoke: (target) => target.toggleQuiet(),
    command: {
      name: "quiet",
      description:
        "let the focused session run: the gate grants what this session already covers; again to end it",
      aliases: ["let-it-run"],
    },
  },
  "help.toggle": {
    chords: ["leader /", "f1"],
    help: "this overlay",
    hotPath: true,
    invoke: (target) => target.toggleHelp(),
    command: {
      name: "keys",
      description: "show the hotkeys overlay",
      aliases: ["help", "shortcuts", "keyboard-shortcuts", "hotkeys"],
    },
  },
  "palette.go": {
    chords: "ctrl+p",
    help: "quick open (/ commands)",
    hotPath: true,
    invoke: (target) => target.openPalette(),
    command: { name: "go", description: "jump to a pane (type / for commands)" },
  },
  "palette.commands": {
    chords: ["leader i", "ctrl+shift+p"],
    help: "command palette",
    hotPath: true,
    invoke: (target) => target.openPalette("/"),
    command: { name: "palette", description: "open the command palette", aliases: ["commands"] },
  },
  "pane.commands": {
    chords: [":", "/"],
    help: "this pane's own commands",
    inEveryPane: true,
    invoke: (target) => target.openPaneCommands(),
    command: {
      name: "pane-commands",
      description: "list the focused pane's own commands in a tray at its foot",
      aliases: ["tray"],
    },
  },
  "pane.mark": {
    chords: "leader b",
    help: "mark this pane for a shared theme",
    invoke: (target) => target.toggleMark(),
  },
  "pane.unmark-all": {
    chords: "none",
    help: "unmark every marked pane",
    invoke: (target) => target.clearMarks(),
    command: { name: "unmark-all", description: "unmark every marked pane" },
  },
  [turnOverActionId]: turnOverAction,
  [creatureThemesActionId]: creatureThemesAction,
  "needs-you.next": {
    chords: "leader n",
    help: "go to the next thing waiting on you",
    invoke: (target) => target.nextNeedsYou(),
    command: {
      name: "needs-you-next",
      description: "jump to the next item waiting on you: asks first, then the oldest",
    },
  },
  "needs-you.back": {
    chords: "leader shift+n",
    help: "back to where you were before the jump",
    invoke: (target) => target.returnFromNeedsYou(),
    command: {
      name: "needs-you-back",
      description: "return to the pane you left for the last needs-you jump",
    },
  },
  "needs-you.strip": {
    chords: "none",
    help: "show or hide the needs-you strip",
    invoke: (target) => target.toggleNeedsYouStrip(),
    command: {
      name: "needs-you-strip",
      description: "show or hide the one-line needs-you strip above the status line",
    },
  },
  "top-bar.mode": {
    chords: "none",
    help: "top bar: what needs you, search, or off",
    invoke: (target, argument) => target.switchTopBar(argument),
    command: {
      name: "top-bar",
      description:
        "show what needs you or a search above the panes, or give them the room; again cycles",
      argument: { hint: "[attention|search|off]", choices: topBarChoices },
    },
  },
  "trust.workspace": {
    chords: "leader u",
    help: "trust this workspace",
    invoke: (target) => target.trustWorkspace(),
    command: {
      name: "trust",
      description: "trust this workspace: memory, changes, terminal, LSP and project config",
    },
  },
};

export const appActions: Record<string, AppAction> = { ...coreActions, ...paneActions };

export const composerHotPath = ["enter", "alt+enter", "escape"] as const;

export const appBindings: Record<string, BindingSpec> = Object.fromEntries(
  Object.entries(appActions).map(([name, action]) => [name, action.chords]),
);

export const bindingHelp: Record<string, string> = Object.fromEntries(
  Object.entries(appActions).map(([name, action]) => [name, action.help]),
);

export const chainedActions: readonly string[] = Object.entries(appActions)
  .filter(([, action]) => action.chains)
  .map(([name]) => name);

export const exclusiveScopes: readonly PaneKind[] = keyboardOwners;

export const actionScopes: Record<string, PaneKind | typeof everyPane> = Object.fromEntries(
  Object.entries(appActions).flatMap(([name, action]) => {
    const scope = action.inEveryPane ? everyPane : action.scope;
    return scope === undefined ? [] : [[name, scope]];
  }),
);

export const hotPathActions: readonly string[] = Object.entries(appActions)
  .filter(([, action]) => action.hotPath)
  .map(([name]) => name);

function ordinalActions(): Record<string, AppAction> {
  return Object.fromEntries(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((ordinal) => [
      `focus.pane${ordinal}`,
      {
        chords: `alt+${ordinal}`,
        help: `focus pane ${ordinal}`,
        ...(ordinal === 1 && { hotPath: true as const }),
        invoke: (target: ActionTarget) => target.focusOrdinal(ordinal),
      },
    ]),
  );
}
