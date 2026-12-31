import {
  type ConsoleClient,
  emptyProjection,
  type ServerFeed,
  type SessionProjection,
} from "@keywork-app/client";
import { defaultHub, type YardSetting } from "@keywork-app/habitat";
import {
  type FeedItem,
  isSurfaceRefusal,
  type ModelCandidate,
  type PromiseChoiceId,
  type Setting,
} from "@keywork-app/protocol";
import {
  type Accessor,
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  For,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import { type AppFault, AppFaultCard, faultCommands } from "../chrome/app-fault.tsx";
import { DrawBoundary } from "../chrome/draw-boundary.tsx";
import { FirstRun } from "../chrome/first-run.tsx";
import { gapSeamReach, rootRemPx } from "../chrome/gap.ts";
import { creatureInTitle } from "../chrome/identity.ts";
import {
  createStripPreference,
  NeedsYouStrip,
  type StripLine,
  stripLine,
} from "../chrome/needs-you-strip.tsx";
import { type LifecycleState, PaneFrame } from "../chrome/pane-frame.tsx";
import { PaneShelf, type ShelfItem } from "../chrome/pane-shelf.tsx";
import { useProductProfile } from "../chrome/product.ts";
import { afterTheLeader, type LegendKey, QuietLine } from "../chrome/quiet-line.tsx";
import { readingMs } from "../chrome/reading-time.ts";
import { gapCells } from "../chrome/root-attributes.ts";
import { sessionName } from "../chrome/session-name.ts";
import type { PaneSignal } from "../chrome/signals.ts";
import { StatusLine } from "../chrome/status-line.tsx";
import { telemetry } from "../chrome/telemetry.ts";
import { TopBar } from "../chrome/top-bar.tsx";
import {
  createTopBarPreference,
  topBarChoice,
  topBarNotices,
  topBarUsage,
} from "../chrome/top-bar-mode.ts";
import { createUpdateOffer, updateCommands } from "../chrome/update-offer.ts";
import { ownTheme } from "../chrome/wearing.ts";
import { followCompanion } from "../companion/console.ts";
import { createCompanionController } from "../companion/floating.ts";
import { createSteadBeside } from "../companion/stead-beside.ts";
import { createFeedKeys } from "../feed/actions.ts";
import { createFeedActs, type HeMoved, type ProjectReach, type ShownThing } from "../feed/acts.ts";
import { createFeedCast } from "../feed/cast.ts";
import { FeedColumn } from "../feed/column.tsx";
import { type FeedItems, feedItemsOf, feedPicks, feedWords } from "../feed/index.ts";
import { nothingNeedsHim } from "../feed/list.tsx";
import { FeedRows } from "../feed/rows.tsx";
import { lookingAtFeed } from "../feed/seen.ts";
import type { FeedStore } from "../feed/store.ts";
import { followActivations } from "../host/activation.ts";
import { openInEditorWith } from "../host/editor.ts";
import { describeFailure, type HostPort, type SteadStands } from "../host/port.ts";
import { followStance } from "../host/stance.ts";
import { holdsModifiersOf } from "../keys/held.ts";
import {
  type ActionTarget,
  actionScopes,
  appActions,
  bindingHelp,
  type Chord,
  chainHint,
  chordsOfKey,
  formatChord,
  type Keymap,
  type KeymapResult,
  keymapFromConfig,
  narrowChainHint,
} from "../keys/index.ts";
import { listenForKeys } from "../keys/listen.ts";
import { createLiveKeymap, followKeybindings, foreignActionsLine } from "../keys/live.ts";
import { isTextField, keyFocusOf, keyTargetOf } from "../keys/typing.ts";
import {
  type Direction,
  type DockSide,
  type DropZone,
  dropZoneRects,
  type PaneId,
  type PointerIntent,
  type Rect,
  type Scene,
  type Screen,
  sameSeam,
  seamZoneRect,
  type Verdict,
} from "../layout/index.ts";
import { OrdinalBadge, ZoomBadge } from "../layout/pane-badges.tsx";
import { ModelSetupDialog } from "../model-setup/dialog.tsx";
import { createOnboardingController } from "../onboarding/controller.ts";
import { cloudStandingOf } from "../onboarding/index.tsx";
import { introducingClient } from "../onboarding/introduction.ts";
import { followIntroductions } from "../onboarding/introductions.ts";
import type { AskPick } from "../page/ask-card.tsx";
import { actionCommand } from "../palette/action-commands.ts";
import { CommandRegistry, type CommandSpec } from "../palette/commands.ts";
import { markCommand } from "../palette/mark-commands.ts";
import {
  HelpOverlay,
  helpSections,
  Palette,
  type PaletteMode,
  type PaletteState,
  paletteModeOf,
  paletteShortcut,
} from "../palette/palette.tsx";
import { PaneTray } from "../palette/pane-tray.tsx";
import {
  botJumps,
  type SurfaceCommandSeams,
  surfaceCommands,
} from "../palette/surface-commands.ts";
import { inferenceWords } from "../panes/conversation/controls.ts";
import { createCreatureNames } from "../panes/creature/names.ts";
import {
  definitionOf,
  type PaneDefinition,
  type PaneKind,
  type PaneSpec,
  parsePaneSpec,
  type ShellSeams,
} from "../panes/index.ts";
import { holdKeysWherePressed, sendStrayKeysHome } from "../panes/keyboard-home.ts";
import { workingSession } from "../panes/overview/working-session.ts";
import { settledNotice } from "../panes/posture/index.tsx";
import {
  type ActionCommand,
  createCloseGate,
  noUseForIt,
  type PaneActionHandler,
  type PaneSpecBase,
} from "../panes/registry.ts";
import { kindWorkedIn, settingShownBy } from "../panes/setting/index.tsx";
import { createSteadPlaceBoard } from "../panes/stead/block/board.ts";
import type { TownGround } from "../panes/stead/ground.tsx";
import { type SteadHomeScope, shellForStead } from "../panes/stead/home-scope.ts";
import { type HomeConnection, homeShell } from "../panes/stead/home-shell.ts";
import type { SteadSpec } from "../panes/stead/index.tsx";
import { steadPane, townViewActions } from "../panes/stead/index.tsx";
import { answerUpkeepQuestion } from "../panes/stead/upkeep-questions.ts";
import { postureStorageKey } from "../posture/record.ts";
import { createTrustSetup, followTrustArrival } from "../posture/trust-setup.ts";
import { followSmallStead } from "../small-stead/index.tsx";
import { smallSteadWords } from "../small-stead/switch.ts";
import { paneOutsideActionId, panesInsideActionId } from "../surfaces/actions.ts";
import { offerSurfacesPerfHook } from "../surfaces/feel/perf-hook.ts";
import { pageOnDesk } from "../surfaces/outside/across.ts";
import type { GroundKept } from "../surfaces/outside/ground.ts";
import type { PaneFacts } from "../surfaces/outside/panes-outside.tsx";
import {
  documentOf,
  everyWindow,
  focusedIn,
  holdsFocus,
  isElement,
  isPageBody,
  listenInEveryDocument,
  listenInEveryWindow,
  openWindows,
  restsOnPage,
  windowOf,
} from "../surfaces/runtime/index.ts";
import { attireStorageKey, createAttire, type Outfit } from "../theme/attire.ts";
import type { Theme } from "../theme/schema.ts";
import { keyworkNight } from "../theme/themes.ts";
import { type ThemeVariables, themeVariables } from "../theme/variables.ts";
import { createWardrobe } from "../theme/wardrobe.ts";
import { yardToggleActionId } from "../yard/actions.ts";
import type { PanelWay } from "../yard/entering.ts";
import { createYardSurface, Yard } from "../yard/index.ts";
import { reaches } from "../yard/layout.ts";
import { panelIdAt } from "../yard/panels.ts";
import { satellitePaneId, titleOfSetting } from "../yard/satellites.ts";
import { acceptHeldChore } from "./accept-chore.ts";
import { answerHeldAsk, askInReach } from "./answer-ask.ts";
import {
  type ConversationHub,
  conversationHub,
  hubColumn,
  hubTabsHeight,
  tabbedOut,
} from "./conversation-hub.ts";
import { createDraftLedger } from "./drafts.ts";
import {
  creaturesListed,
  recordSteadSummoned,
  steadSummonedAt,
  steadSummonStorageKey,
  steadSummonWanted,
} from "./first-frame.ts";
import {
  chosenCreatureKey,
  createChosenCreature,
  createFrontPreference,
  frontLook,
  frontWords,
  type GroundSeat,
  groundKept,
  groundSeats,
  groundStanding,
  hasItsOwnSeatOnTheGround,
  homeWords,
  leaderLegendActs,
  standsOnTheGround,
  townRoom,
} from "./front.ts";
import {
  createKeyboardScope,
  type KeyboardScope,
  KeyboardScopeProvider,
  paneIdOf,
} from "./keyboard-claim.ts";
import { createRoomMaker, roomNotices } from "./making-room.ts";
import { createPaneMarks } from "./marks.ts";
import { modelsReadingOf } from "./models.ts";
import { heldChoresAmong } from "./needs-you.ts";
import { createJumps, type NeedsYouPlace } from "./needs-you-jumps.ts";
import type { NeedsYouQueue } from "./needs-you-queue.ts";
import type { KeeperNotifications } from "./notifications.ts";
import { OpenFailureCard, type OpenFailureNotice } from "./open-failure.tsx";
import { createOutsidePanes, kindsKeptInside, outsideNotices } from "./outside-panes.ts";
import { decidedAmong, overturnStanding } from "./overturn.ts";
import { createPlacePanes, settingPlaceOf } from "./place-panes.ts";
import { bindPointerGestures, type PointerGestures } from "./pointer-gestures.ts";
import {
  createPressedSets,
  type SetBroughtForward,
  type SetOutAs,
  type SetPressed,
  type SetTakenAs,
  type SetTakenIn,
} from "./pressed-sets.ts";
import { toggleSessionQuiet } from "./quiet.ts";
import {
  backNotice,
  isLost,
  reconnectCommand,
  type ServerStanding,
  serverUp,
  standingLine,
} from "./server-standing.ts";
import { createSessionReads } from "./session-reads.ts";
import type { SessionStore } from "./session-store.ts";
import { createSettingPanes } from "./setting-panes.ts";
import {
  createTiler,
  type PaneSlot,
  parseTilerState,
  refusalNotices,
  type ShelfEntry,
} from "./tiler.ts";
import { createTrustFlow, type TrustFlow } from "./trust.ts";
import { TrustCard } from "./trust-card.tsx";
import {
  createHandTeller,
  creatureThemesIn,
  notShownNotes,
  shownWhere,
  turnOverActionId,
  turnOverTitle,
  windowThemePicks,
  windowThemeWords,
} from "./window-themes.ts";
import "./front.css";

export interface WorkspaceViewProps {
  home?: boolean | undefined;
  // From a project opened in the home's console: back home, the project left serving.
  goHome?: (() => void) | undefined;
  prepareSteadHome?: ((retry?: boolean) => void) | undefined;
  steadHomeFailure?: string | undefined;
  steadHome?: ((shell: ShellSeams) => SteadHomeScope | undefined) | undefined;
  openFailure?: OpenFailureNotice | undefined;
  appFault?: AppFault | undefined;
  host: HostPort;
  workspace: string;
  serverLabel: string;
  store: SessionStore;
  client: ConsoleClient;
  feed: ServerFeed;
  feedItems?: FeedStore | undefined;
  visits?: ProjectVisits | undefined;
  needsYou: NeedsYouQueue;
  notifications?: KeeperNotifications | undefined;
  attached?: boolean | undefined;
  standing?: ServerStanding | undefined;
  keymap?: Keymap | undefined;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined;
}

type Overlay =
  | {
      kind: "palette";
      query: string | undefined;
      remembered: PaletteState | undefined;
      scope: PaneKind | undefined;
    }
  | { kind: "help" }
  | { kind: "tray"; pane: PaneId; commands: readonly CommandSpec[] }
  | undefined;

// The bound projects' servers reached for a feed item's windows without opening the project here.
export interface ProjectVisits {
  readonly visited: Accessor<readonly VisitedServer[]>;
  visit(identity: string): Promise<VisitedServer | undefined>;
}

export interface VisitedServer extends HomeConnection {
  identity: Accessor<{ readonly identity: string } | undefined>;
}

export function WorkspaceView(props: WorkspaceViewProps) {
  const keyboard = createKeyboardScope();
  return (
    <KeyboardScopeProvider value={keyboard}>
      <WorkspaceSurface {...props} keyboard={keyboard} />
    </KeyboardScopeProvider>
  );
}

function WorkspaceSurface(props: WorkspaceViewProps & { keyboard: KeyboardScope }) {
  const keyboard = props.keyboard;
  const onboarding = createOnboardingController();
  const companion = createCompanionController();
  const storage = props.storage ?? localStorageOrNone();
  const profile = useProductProfile();
  const storageKey = `${profile.id}.layout:${props.workspace}`;
  const tiler = createTiler(restoredState(storage, storageKey));
  const keymap = props.keymap ?? keymapFromConfig();
  const live = createLiveKeymap(keymap);
  const keys = live.keys;
  const registry = new CommandRegistry();
  const update = createUpdateOffer(props.host);
  registry.addSource(() => updateCommands(update, profile));
  registry.addSource(() => (props.appFault === undefined ? [] : faultCommands(props.appFault)));
  const wardrobe = createWardrobe({
    serverThemes: () => props.store.surfaces.state.themes,
    storage,
  });
  const paneTitle = (spec: PaneSpec): string => definitionOf(spec.kind).title(spec, shell);
  const sessionOfPane = (paneId: PaneId): string | undefined => {
    const spec = tiler.spec(paneId);
    return spec !== undefined && "sessionId" in spec ? spec.sessionId : undefined;
  };
  const creatureThemes = creatureThemesIn(storage);
  const settingOn = (paneId: PaneId) =>
    yard.settings().find((setting) => satellitePaneId(setting) === paneId) ??
    settingShownBy(tiler.spec(paneId));
  const worksIn = (paneId: PaneId): boolean => {
    const spec = tiler.spec(paneId);
    return spec !== undefined && definitionOf(kindWorkedIn(spec)).attire === "work";
  };
  const chooserOf = ({ id, creature, sessionId }: ThemedSetting): string => {
    const held = yard.settings().find((setting) => setting.id === id);
    if (held !== undefined) return yard.ownerOf(held);
    if (creature !== null) return shell.creatureNames?.nameOf(creature) ?? creature;
    const { store } = yard.shellOf({ id });
    return sessionName(store.summary(sessionId), store.projection(sessionId));
  };
  const tellHisHand = createHandTeller((setting) => yard.clearTheme(setting));
  const attire = createAttire({
    wardrobe,
    storage,
    storageKey: attireStorageKey(props.workspace),
    arcOf: (paneId) => props.store.summary(sessionOfPane(paneId))?.arc,
    dressable: (paneId) =>
      worksIn(paneId) || tiler.isOutside(paneId) || settingOn(paneId) !== undefined,
    titleOf: (paneId) => {
      const spec = tiler.spec(paneId);
      if (spec !== undefined) return paneTitle(spec);
      const setting = settingOn(paneId);
      return setting === undefined ? paneId : titleOfSetting(setting);
    },
    arcTheme: (slug) => props.store.surfaces.arcTheme(slug),
    onArcWorn: (slug, theme) => recordArcTheme(slug, theme),
    themeAsked: (paneId) => {
      const setting = settingOn(paneId);
      if (setting?.theme === undefined || setting.themeBy === "keeper") return undefined;
      return { theme: setting.theme, by: chooserOf(setting) };
    },
    creaturesMayChoose: creatureThemes.mayChoose,
    shownHere: (paneId) =>
      shownWhere(windowThemePicks.shownWhere, {
        outside: tiler.isOutside(paneId),
        work: worksIn(paneId),
      }),
    onHisHand: (paneId) => tellHisHand(settingOn(paneId)),
  });
  const turnOver = (paneId: PaneId): void => {
    const turned = attire.turnOver(paneId);
    if ("refused" in turned) say(turned.refused);
  };
  const turnOverSays = (paneId: PaneId): string =>
    turnOverTitle(attire.outfit(paneId), keys.describe(turnOverActionId));
  const marks = createPaneMarks((paneId) => tiler.spec(paneId) !== undefined);
  const quiet = props.store.quiet;
  const drafts = createDraftLedger({ storage, key: `${profile.id}.drafts:${props.workspace}` });
  const strip = createStripPreference(storage);
  const topBar = createTopBarPreference(storage, profile);
  const front = createFrontPreference(storage, profile);
  const onTheGround = (): boolean =>
    standsOnTheGround(profile, props.home === true, front.layout());
  const chosen = createChosenCreature(storage, chosenCreatureKey(profile, props.workspace));
  const [screen, setScreen] = createSignal<Screen>({ width: 1280, height: 800 });
  const [overlay, setOverlay] = createSignal<Overlay>();
  const rememberedPalettes = new Map<PaletteMode, PaletteState>();
  let overlayLeftPanel: string | undefined;
  let leftOutside: PaneId | undefined;
  let pressedIn: Node = document;
  const openOverlay = (next: Overlay): void => {
    endChain();
    if (overlay() === undefined) overlayLeftPanel = yard.panels.inside();
    if (next?.kind !== "tray") leaveForTheConsole();
    setOverlay(next);
  };
  const leaveForTheConsole = (): void => {
    const pressedOutside = outsidePanes.paneAt(pressedIn);
    if (pressedOutside === undefined) return;
    leftOutside ??= pressedOutside;
    outsidePanes.focusConsole();
  };
  const returnOutside = (): void => {
    if (overlay() !== undefined || yard.control.railActive()) return;
    const pane = leftOutside;
    leftOutside = undefined;
    if (pane !== undefined && tiler.focused() === pane) outsidePanes.focus(pane);
  };
  createEffect(
    on(overlay, (open, wasOpen) => {
      if (open !== undefined || wasOpen === undefined) return;
      const panel = overlayLeftPanel;
      overlayLeftPanel = undefined;
      returnOutside();
      if (panel !== undefined && yard.panels.focus(panel)) return;
      if (!keyboard.restore()) keyboard.returnHome();
      settleKeyboardSoon();
    }),
  );
  const [leaderArmed, setLeaderArmed] = createSignal(false);
  const [chaining, setChaining] = createSignal(false);
  const [ordinalsShown, setOrdinalsShown] = createSignal(false);
  const [notice, setNotice] = createSignal<string>();
  const [seen, setSeen] = createSignal<Record<PaneId, number>>({});
  const [changingLayer, setChangingLayer] = createSignal<PaneId>();
  const floatFocused = (): Verdict => {
    const pane = tiler.focused();
    setChangingLayer(pane);
    setTimeout(() => setChangingLayer((held) => (held === pane ? undefined : held)), layerChangeMs);
    return tiler.float(screen());
  };
  const localHandlers = new Map<PaneId, PaneActionHandler>();
  const awaitingHandlers = new Map<PaneId, () => void>();
  const closeGate = createCloseGate();
  const [gestures, setGestures] = createSignal<PointerGestures>();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  let workspaceRoot: HTMLDivElement | undefined;
  let stage: HTMLDivElement | undefined;

  const say = (text: string): void => {
    setNotice(text);
    setTimeout(
      () => setNotice((current) => (current === text ? undefined : current)),
      readingMs(text),
    );
  };
  const recordArcTheme = async (slug: string, theme: string | null): Promise<void> => {
    const answer = await props.client.setArcTheme(slug, theme);
    if (isSurfaceRefusal(answer)) say(`${answer.detail} · worn in this window only`);
  };
  const act = (verdict: Verdict, otherwise?: string): void => {
    const line = verdict.ok ? verdict.notice : (verdict.notice ?? refusalLine(verdict, otherwise));
    if (line !== undefined) say(line);
  };
  const refusalLine = (
    verdict: Extract<Verdict, { ok: false }>,
    otherwise: string | undefined,
  ): string | undefined =>
    verdict.refused === "outside"
      ? outsideNotices.isOutside(keys.describe(paneOutsideActionId))
      : otherwise;

  const paneBodies = new Map<PaneId, HTMLElement>();
  const groundOf = (pane: PaneId | undefined): HTMLElement | undefined =>
    (pane === undefined ? undefined : paneBodies.get(pane))?.closest<HTMLElement>(
      "[data-pane-id]",
    ) ?? undefined;
  const focusStrayedFrom = (ground: HTMLElement): boolean => {
    if (restsOnPage(ground)) return true;
    const active = focusedIn(ground);
    return active !== null && stage?.contains(active) === true && !ground.contains(active);
  };
  const settleKeyboard = (): void => {
    if (disposed || overlay() !== undefined || keyboard.restore()) return;
    const ground = groundOf(tiler.focused());
    if (ground === undefined || !focusStrayedFrom(ground)) return;
    keyboard.returnHome();
    if (!ground.contains(focusedIn(ground))) ground.focus({ preventScroll: true });
  };
  const settleKeyboardSoon = (): void => queueMicrotask(settleKeyboard);
  const catchFallingFocus = (event: FocusEvent): void => {
    if (event.relatedTarget !== null || !isElement(event.target)) return;
    const fellFrom = event.target;
    const panel = panelIdAt(fellFrom);
    queueMicrotask(() => {
      if (!restsOnPage(fellFrom)) return;
      if (panel === undefined || !yard.panels.focus(panel)) settleKeyboard();
    });
  };
  const strayedInto = (ground: HTMLElement, target: Element): boolean =>
    isPageBody(target) ? documentOf(target) === documentOf(ground) : ground.contains(target);
  const takeStrayKeyHome = (target: Element): HTMLElement | undefined => {
    const pane = tiler.focused();
    const ground = groundOf(pane);
    if (pane === undefined || ground === undefined || overlay() !== undefined) return undefined;
    if (!strayedInto(ground, target)) return undefined;
    const home = keyboard.homeOf(pane);
    if (home?.contains(target)) return undefined;
    if (home !== undefined) home.focus({ preventScroll: true });
    else keyboard.returnHome();
    const landed = focusedIn(ground);
    return isElement(landed) && landed !== target && ground.contains(landed)
      ? (landed as HTMLElement)
      : undefined;
  };
  const focusedSession = (): string | undefined => {
    const spec = tiler.focusedSpec();
    return spec?.kind === "conversation" ? spec.sessionId : undefined;
  };
  const focusedKind = (): PaneKind | undefined => {
    const spec = tiler.focusedSpec();
    return spec === undefined ? undefined : kindWorkedIn(spec);
  };

  const trust = createTrustFlow({
    client: props.client,
    feed: props.feed,
    restart: async () => {
      await props.host.restartServer(props.workspace);
      await props.store.refresh();
    },
    attached: () => props.attached === true,
    composedTrusted: async () => (await props.client.permissions()).trusted,
    folder: props.workspace,
    say: (line) => say(line),
  });
  onCleanup(() => trust.dispose());
  const standing = (): ServerStanding => props.standing ?? serverUp;
  createEffect(
    on(standing, (now, before) => {
      if (before?.kind !== "lost" || now.kind !== "up") return;
      say(backNotice(props.serverLabel));
      void trust.refresh();
      void props.store.refresh();
    }),
  );
  const reconnect = async (): Promise<void> => {
    say("looking for the server again");
    const reopened = await props.host.restartServer(props.workspace);
    if (!reopened.ok) say(`still no server · ${describeFailure(reopened.failure)}`);
  };
  const projectTrusted = createMemo(() => trust.state().kind === "trusted");
  createEffect(
    on(projectTrusted, (trusted) => {
      const scope = { workspace: props.workspace, projectTrusted: trusted };
      onCleanup(followKeybindings(props.host, scope, live, say));
    }),
  );
  const trustSetup = createTrustSetup({
    client: props.client,
    storage,
    storageKey: postureStorageKey(props.workspace),
  });

  const paneShowing = (sessionId: string): PaneId | undefined => {
    tiler.version();
    return tiler.findPane((spec) => spec.kind === "conversation" && spec.sessionId === sessionId);
  };
  const focusedFreshConversation = (): PaneId | undefined => {
    const spec = tiler.focusedSpec();
    return spec?.kind === "conversation" && spec.sessionId === undefined
      ? tiler.focused()
      : undefined;
  };
  const showPlace = (place: NeedsYouPlace): void => {
    if (place.kind === "porch") {
      act(tiler.summon({ kind: steadPane.kind }, screen()));
      return;
    }
    if (place.workspace !== props.workspace) {
      const scope = steadHome();
      if (scope?.shell.workspace === place.workspace) {
        const existing = tiler.lastFocusedOf(steadPane.kind);
        const shown =
          existing === undefined
            ? tiler.summon({ kind: steadPane.kind }, screen())
            : tiler.focus(existing);
        act(shown);
        if (!shown.ok) return;
        if (place.kind === "session")
          scope.openSession({ workspace: scope.workspace, session: place.sessionId });
        else scope.shell.openPane({ kind: place.kind });
      } else {
        void props.host.switchWorkspace(place.workspace);
      }
      return;
    }
    if (place.kind === "memory") {
      act(tiler.summon({ kind: "memory" }, screen()));
      return;
    }
    if (place.kind === "chores") {
      act(tiler.summon({ kind: "chores" }, screen()));
      return;
    }
    const showing = paneShowing(place.sessionId);
    if (showing === undefined) shell.sessions.openSession(place.sessionId);
    else act(tiler.focus(showing));
  };
  const jumps = createJumps({
    items: () => props.needsYou.items(),
    focused: () => tiler.focused(),
    show: showPlace,
    refocus: (pane) => tiler.spec(pane) !== undefined && tiler.focus(pane).ok,
  });
  const arcOutfit = (slug: string | undefined): Outfit | undefined => {
    const name = slug === undefined ? undefined : attire.worn({ kind: "arc", slug });
    const fitting = wardrobe.fittings().find((candidate) => candidate.name === name);
    return fitting === undefined || !("theme" in fitting)
      ? undefined
      : { theme: fitting.theme, source: "arc", arc: slug };
  };
  const dressedSession = (sessionId: string): Outfit | undefined => {
    const pane = paneShowing(sessionId);
    const outfit =
      pane === undefined ? arcOutfit(props.store.summary(sessionId)?.arc) : attire.outfit(pane);
    return outfit?.source === "window" ? undefined : outfit;
  };
  const [lastIdeSession, setLastIdeSession] = createSignal<string>();
  const [hubConversation, setHubConversation] = createSignal<PaneId>();
  createEffect(() => {
    const spec = tiler.focusedSpec();
    if (spec?.kind !== "conversation") return;
    setLastIdeSession(spec.sessionId);
    setHubConversation(tiler.focused());
  });
  const hubThread = (): string | undefined => {
    const pane = hubConversation();
    const spec = pane === undefined ? undefined : tiler.spec(pane);
    return spec?.kind === "conversation" ? spec.sessionId : undefined;
  };
  const reads = createSessionReads();
  createEffect(() => reads.sight(props.store.state.summaries));
  createEffect(() => {
    const looking = props.store.summary(focusedSession());
    if (looking !== undefined) reads.read(looking);
  });

  const steadIsTheFront = profile.startup === "creature";
  const giveKeysToTheStead = (): boolean => {
    const stead = steadIsTheFront ? tiler.lastFocusedOf(steadPane.kind) : undefined;
    if (stead === undefined || stead === tiler.focused()) return false;
    act(tiler.focus(stead));
    return true;
  };
  const steadPlaces = createSteadPlaceBoard();
  const openInside = (spec: PaneSpec): void => {
    if (spec.kind === "conversation" && spec.sessionId !== undefined)
      shell.sessions.openSession(spec.sessionId);
    else shell.openPane(spec);
  };

  const setOutSet = (set: SetPressed<PaneSpecBase>): Promise<SetOutAs> => {
    const parsed = set.things.flatMap((spec, at) => {
      const thing = parsePaneSpec(spec);
      return thing === undefined ? [] : [{ thing, at }];
    });
    const leadAt = parsed.findIndex(({ at }) => at === set.lead);
    return pressedSets.setOut({
      ...set,
      things: parsed.map(({ thing }) => thing),
      lead: leadAt === -1 ? undefined : leadAt,
      seats: set.seats === undefined ? undefined : parsed.map(({ at }) => set.seats?.[at]),
    });
  };
  const takeInSet = (set: SetTakenIn<PaneSpecBase>): Promise<SetTakenAs> =>
    pressedSets.takeIn({ ...set, things: set.things.flatMap((spec) => parsePaneSpec(spec) ?? []) });
  const bringSetForward = (set: SetBroughtForward<PaneSpecBase>): boolean =>
    pressedSets.bringForward({ things: set.things.flatMap((spec) => parsePaneSpec(spec) ?? []) });

  const shell: ShellSeams = {
    get steadHome() {
      return steadHome();
    },
    get prepareSteadHome() {
      return props.prepareSteadHome;
    },
    get steadHomeFailure() {
      return props.steadHomeFailure;
    },
    currentIdeSession: lastIdeSession,
    companion,
    onboarding,
    creatureNames: createCreatureNames(),
    store: props.store,
    client: props.client,
    feed: props.feed,
    trust,
    trustSetup,
    wardrobe,
    attire,
    marks,
    quiet,
    drafts,
    needsYou: {
      queue: props.needsYou,
      reads,
      revealing: jumps.revealing,
      jump: jumps.to,
      visit: (sessionId) =>
        jumps.toPlace({ kind: "session", workspace: props.workspace, sessionId }),
      dressed: dressedSession,
    },
    get notifications() {
      return props.notifications;
    },
    get feedItems() {
      return feedItems();
    },
    server: standing,
    openPane: (spec) => {
      const parsed = parsePaneSpec(spec);
      if (parsed !== undefined && !setOutOverTheGround(parsed)) act(tiler.summon(parsed, screen()));
    },
    steadPlaces,
    ground: () => townGround(),
    setOut: (spec, place) => {
      companion.choosePlace(place);
      const parsed = parsePaneSpec(spec);
      if (parsed === undefined) return;
      if (parsed.kind === "conversation" && onTheGround()) show(parsed);
      else placePanes.setOut(parsed, place);
    },
    setOutTogether: (specs, place) => {
      companion.choosePlace(place);
      placePanes.setOutTogether(
        specs.flatMap((spec) => parsePaneSpec(spec) ?? []),
        place,
      );
    },
    setOutSet,
    takeInSet,
    bringSetForward,
    bringForward: (place) => placePanes.bringForward(place),
    keysToTheStead: () => void giveKeysToTheStead(),
    closePane: (paneId) => act(closePane(paneId)),
    openFromSetting: (settingId, what) => {
      const from = yard.settings().find((setting) => setting.id === settingId);
      if (from !== undefined) yard.open(from, what);
    },
    shellOfSetting: (settingId) => yard.shellOf({ id: settingId }),
    openInEditor: async (path, line) => {
      try {
        say(await openInEditorWith(props.host, props.workspace, path, line));
      } catch (cause) {
        say(cause instanceof Error ? cause.message : String(cause));
        throw cause;
      }
    },
    keys: {
      chord: (action) => keys.describe(action) ?? "an unbound key",
      leader: () => keys.leader(),
    },
    commands: registry,
    host: props.host,
    workspace: props.workspace,
    currentSession: focusedSession,
    focusedPane: () => tiler.focused(),
    rebind: (paneId, spec) => {
      const parsed = parsePaneSpec(spec);
      if (parsed !== undefined) tiler.bind(paneId, parsed);
    },
    unseen: (view, completed) => {
      const unseen = (seen()[view.id] ?? 0) < completed;
      if (!view.focused) return unseen && completed > 0;
      if (unseen) setSeen((current) => ({ ...current, [view.id]: completed }));
      return false;
    },
    sessions: {
      openSession: (sessionId) => {
        const fresh = focusedFreshConversation();
        const spec = { kind: "conversation", sessionId } as const;
        if (fresh !== undefined && paneShowing(sessionId) === undefined) tiler.bind(fresh, spec);
        else show(spec);
      },
      newSession: () => summon(definitionOf("conversation")),
      startSession: async (paneId, text, accept) => {
        const sessionId = await props.store.create();
        if (accept && !accept(sessionId)) return;
        tiler.bind(paneId, { kind: "conversation", sessionId });
        await props.store.open(sessionId);
        await props.store.prompt(sessionId, text, "queue");
      },
    },
  };

  onCleanup(
    followIntroductions({
      workspace: props.workspace,
      storage,
      feed: props.feed,
      models: () => modelsReadingOf(props).read(),
      cloud: () => cloudStandingOf(props.store.state.summaries),
      inject: (session, text, creature) =>
        props.client.inject(session, { text, client: introducingClient, frame: { creature } }),
      open: (session) => shell.sessions.openSession(session),
    }),
  );

  const summon = async (definition: PaneDefinition<PaneSpec>, variant?: string): Promise<void> => {
    if (definition.summon === undefined) return;
    const spec = await definition.summon.spec(shell, variant);
    if (yard.openFromPanel(spec)) return;
    show(spec, variant);
    if (!keyboard.restore()) keyboard.returnHome();
  };
  const show = (spec: PaneSpec, variant?: string): void => {
    if (spec.kind === "conversation" && showInTheGroundsSeat(spec)) return;
    if (setOutOverTheGround(spec, variant)) return;
    const full = spec.kind === "conversation" && tiler.crowds(spec, screen(), variant);
    const lastUsed = full ? tiler.lastFocusedOf("conversation") : undefined;
    if (lastUsed === undefined) act(tiler.summon(spec, screen(), variant));
    else showInPlaceOf(lastUsed, spec);
  };
  const setOutOverTheGround = (spec: PaneSpec, variant?: string): boolean => {
    if (hasItsOwnSeatOnTheGround(spec.kind) || kindsKeptInside.has(spec.kind)) return false;
    if (!onTheGround()) return false;
    if (!outsidePanes.reachesOutside || tiler.summons(spec, variant) !== undefined) return false;
    void outsidePanes
      .standOutside(spec, { origin: "keeper", focus: true, follows: true })
      .then((pane) => {
        if (pane === undefined && !disposed) act(tiler.summon(spec, screen(), variant));
      });
    return true;
  };
  const showInTheGroundsSeat = (spec: PaneSpec & { kind: "conversation" }): boolean => {
    const seated = seatedOnTheGround("conversation");
    if (seated === undefined) return false;
    const showing = spec.sessionId === undefined ? undefined : paneShowing(spec.sessionId);
    if (showing === undefined) tiler.bind(seated, spec);
    act(tiler.focus(showing ?? seated));
    return true;
  };
  const showInPlaceOf = (pane: PaneId, spec: PaneSpec): void => {
    const left = tiler.spec(pane);
    tiler.bind(pane, spec);
    act(tiler.focus(pane));
    if (left?.kind === "conversation" && left.sessionId !== undefined)
      say(
        refusalNotices.shownInstead(paneTitle(spec), paneTitle(left), keys.describe("tree.summon")),
      );
  };
  let stopWatchingTheSetup: (() => void) | undefined;
  onCleanup(() => stopWatchingTheSetup?.());
  const leaveOnceSettled = (pane: PaneId): void => {
    stopWatchingTheSetup?.();
    stopWatchingTheSetup = createRoot((stop) => {
      createEffect(() => {
        tiler.version();
        if (tiler.spec(pane)?.kind !== "posture") return stop();
        if (trustSetup.reading().phase !== "read" || !trustSetup.allDecided()) return;
        say(settledNotice(trustSetup));
        act(closePane(pane));
        stop();
      });
      return stop;
    });
  };
  const setUpTheTrustGranted = async (): Promise<void> => {
    await trustSetup.begin();
    if (disposed || (trustSetup.reading().phase === "read" && trustSetup.allDecided())) return;
    await summon(definitionOf("posture"));
    const pane = tiler.findPane((spec) => spec.kind === "posture");
    if (pane !== undefined) leaveOnceSettled(pane);
  };
  followTrustArrival(trust.state, {
    granted: () => void setUpTheTrustGranted(),
    found: () =>
      void trustSetup.launchNotice().then((line) => {
        if (line !== undefined) say(line);
      }),
  });
  const presentedHome = (): PaneSpec | undefined => {
    if (tiler.focusedSpec()?.kind !== "stead") return undefined;
    return parsePaneSpec(steadHome()?.presentedPane?.());
  };
  const askHolder = () => {
    const presented = presentedHome();
    const home = presented?.kind === "conversation" ? steadHome()?.shell : undefined;
    return {
      store: home?.store ?? props.store,
      sessionId: presented?.kind === "conversation" ? presented.sessionId : focusedSession(),
    };
  };
  const askWaitsInReach = (): boolean => {
    const holder = askHolder();
    return askInReach(holder.store, { sessionId: holder.sessionId }) !== undefined;
  };
  const answerFocusedAsk = (pick: AskPick): void => {
    const holder = askHolder();
    const answering = { store: holder.store, approveKey: shell.keys.chord("ask.approve") };
    void answerHeldAsk(answering, { sessionId: holder.sessionId }, pick, "key").then((line) => {
      if (line !== undefined) say(line);
    });
  };
  const toggleFocusedQuiet = async (): Promise<void> => {
    const chords = {
      quiet: shell.keys.chord("session.quiet"),
      permissions: shell.keys.chord("permissions.summon"),
    };
    say(await toggleSessionQuiet({ quiet, client: props.client, chords }, focusedSession()));
  };
  const toggleMark = (paneId: PaneId): string => {
    if (!marks.has(paneId) && !attire.dressable(paneId))
      return `${attire.describe({ kind: "pane", id: paneId })} always wears the window's theme`;
    marks.toggle(paneId);
    return marks.has(paneId) ? markedNotice(marks.all().length) : "unmarked";
  };
  const toggleFocusedMark = (): void => {
    const focused = tiler.focused();
    say(focused === undefined ? "no pane is focused · nothing to mark" : toggleMark(focused));
  };
  const clearMarks = (): void => {
    const count = marks.all().length;
    marks.clear();
    say(count === 0 ? "no panes are marked" : `unmarked ${paneCount(count)}`);
  };
  const deliverToPane = (paneId: PaneId, action: string, argument?: string): boolean => {
    const handler = localHandlers.get(paneId);
    if (handler !== undefined) return handler(action, argument) !== noUseForIt;
    awaitingHandlers.set(paneId, () => localHandlers.get(paneId)?.(action, argument));
    return true;
  };
  const summonThen = (kind: PaneKind, action?: string, argument?: string): void => {
    void summon(definitionOf(kind)).then(() => {
      const pane = tiler.focused();
      if (action === undefined || pane === undefined || tiler.spec(pane)?.kind !== kind) return;
      deliverToPane(pane, action, argument);
    });
  };
  const trays = new Map<PaneKind, readonly CommandSpec[]>();
  const trayOf = (kind: PaneKind): readonly CommandSpec[] => {
    const built = trays.get(kind) ?? registry.ownedBy(kind);
    trays.set(kind, built);
    return built;
  };
  const openPaneCommands = (): void => {
    const pane = tiler.focused();
    const spec = tiler.focusedSpec();
    const commands = spec === undefined ? [] : trayOf(spec.kind);
    if (pane !== undefined && commands.length > 0) openOverlay({ kind: "tray", pane, commands });
    else if (spec === undefined) say("no pane is focused · nothing to list");
    else say(`${paneTitle(spec)} has no commands of its own`);
  };

  const steadHome = createMemo(() => props.steadHome?.(shell));
  const homeApart = createMemo(() => {
    const scope = steadHome();
    return scope === undefined || scope.shell.workspace === props.workspace
      ? undefined
      : shellForStead(shell, scope);
  });
  const visitedShells = createMemo(() => {
    const apart = homeApart()?.workspace;
    return (props.visits?.visited() ?? [])
      .filter(({ opened }) => ![props.workspace, apart].includes(opened().workspace))
      .map((server) => ({
        identity: server.identity()?.identity,
        shell: homeShell(shell, server, shell.openPane, shell.sessions.openSession) as ShellSeams,
      }));
  });
  const yard = createYardSurface({
    firstFrame: profile.firstFrame,
    shell,
    home: homeApart,
    visited: () => visitedShells().map(({ shell: visitedShell }) => visitedShell),
    leavesTheYard: (setting) => settingPanes.leavesTheYard(setting),
    host: props.host,
    focusedThread: () =>
      focusedSession() ?? (profile.startup === "creature" ? undefined : hubThread()),
    storage,
    chord: shell.keys.chord,
    say,
    returnHome: () => {
      if (!keyboard.restore()) keyboard.returnHome();
    },
  });
  const focusedPaneHub = (): boolean => yard.control.on() && profile.startup !== "creature";
  const room = createRoomMaker({
    port: props.host.surfaces,
    storage,
    storageKey: `${profile.id}.room:${props.workspace}`,
    motion: () => ({ reducedMotion: yard.reducedMotion(), tier: "interact" }),
    panesOutside: () => tiler.outside().length,
    say,
    stepsAside: () => !onTheGround(),
  });
  const standsAsHub = (): boolean => room.standsAsHub() && !focusedPaneHub();
  const arrangesItself = (): boolean => focusedPaneHub() || standsAsHub() || onTheGround();
  const actBesideTheHub = (verdict: Verdict): void =>
    act(standsAsHub() && verdict.ok ? { ok: true } : verdict);
  const outsidePanes = createOutsidePanes({
    tiler,
    port: props.host.surfaces,
    screen,
    viewport: () => ({ width: window.innerWidth, height: window.innerHeight }),
    shownOnPage: () => shownOnPage(),
    bodyOf: (pane) => paneBodies.get(pane),
    factsOf: (pane) => paneFacts(pane),
    motion: () => ({ reducedMotion: yard.reducedMotion(), tier: "interact" }),
    backdrop: () => (wardrobe.wearing() ?? keyworkNight).tokens.background,
    frameInk: (signal, worn) => frameInkOf(signal, worn),
    chord: (action) => keys.describe(action),
    say,
    act: actBesideTheHub,
    placesChanged: (what) => settingPanes.placesChanged(what),
    makeRoom: room.makeRoom,
    consoleSteps: room.steps,
    backOnTheRail: (pane, why) => settingPanes.backOnTheRail(pane, why),
    putAway: (pane) => settingPanes.putAway(pane),
    setOutAgain: (seats) => settingPanes.setOutAgain(seats),
    placeOnPage: steadPlaces.onPage,
    groundOnPage: () => keptOnPage(),
  });
  onCleanup(
    offerSurfacesPerfHook(window, () => ({
      popOutside: outsidePanes.popOutside,
      setOutSet: shell.setOutSet,
      takeInSet: shell.takeInSet,
    })),
  );
  const steadBeside = createSteadBeside({
    tiler,
    outside: outsidePanes,
    deliver: (pane, action, argument) => deliverToPane(pane, action, argument),
    summonInside: () => void summon(definitionOf(steadPane.kind)),
    hearKeys: (heard) =>
      listenForKeys((event) => {
        if (!keymap.armed(performance.now())) heard(event);
      }),
  });
  onCleanup(steadBeside.dispose);
  const waitingForRoom = (onto: Screen): number =>
    tiler.shelf(onto).filter((entry) => entry.why === "tucked").length;
  const unfoldingWouldCrowd = (): boolean => {
    const field = workspaceRoot?.querySelector<HTMLElement>(".kw-yard");
    if (field == null || field.clientWidth === 0 || focusedPaneHub()) return false;
    const hub = defaultHub({ x: 0, y: 0, width: field.clientWidth, height: field.clientHeight });
    return waitingForRoom(hub) > waitingForRoom(screen());
  };
  const shellsApart = (): ShellSeams[] => {
    const apart = homeApart();
    return [
      ...(apart === undefined ? [] : [apart]),
      ...visitedShells().map(({ shell: visitedShell }) => visitedShell),
    ];
  };
  const feedsHeard = createMemo(() => [props.feed, ...shellsApart().map((apart) => apart.feed)]);
  const settingsStillOut = async () => {
    const listings = await Promise.all(
      [shell, ...shellsApart()].map((held) =>
        Promise.resolve()
          .then(() => held.client.settings())
          .catch(() => undefined),
      ),
    );
    return listings.every(Array.isArray) ? listings.flat() : undefined;
  };
  const settingPanes = createSettingPanes({
    tiler,
    outside: outsidePanes,
    settings: yard.settings,
    feeds: feedsHeard,
    listed: settingsStillOut,
    clientOf: (setting) => yard.shellOf(setting).client,
    answer: yard.answer,
    unfoldsBeside: yard.control.on,
    crowds: unfoldingWouldCrowd,
    opensOutside: () => standsAsHub() || onTheGround(),
    facing: (place, creature) => steadPlaces.face(place, creature),
    themeNotShown: (setting, pane) => {
      const why = attire.notShown(pane ?? satellitePaneId(setting));
      return why === undefined ? undefined : notShownNotes[why];
    },
    storage,
    storageKey: `${profile.id}.put-away:${props.workspace}`,
  });
  const staysInside = (spec: PaneSpec): boolean =>
    kindsKeptInside.has(spec.kind) || (spec.kind === "conversation" && onTheGround());
  const placePanes = createPlacePanes({
    tiler,
    outside: outsidePanes,
    onPage: steadPlaces.onPage,
    settingPlaceOf: (pane) => settingPlaceOf(yard.settings(), tiler.spec(pane)),
    slotOf: (pane) =>
      workspaceRoot?.querySelector<HTMLElement>(`.kw-slot[data-pane-id="${pane}"]`) ?? undefined,
    openInside,
    keptInside: staysInside,
    motion: () => ({ reducedMotion: yard.reducedMotion(), tier: "interact" }),
    act,
    setOutSet: (things, place) => {
      const onPage = onTheGround() ? steadPlaces.onPage(place) : undefined;
      return onPage === undefined ? undefined : setOutFromAPlace(things, onPage);
    },
  });
  const setOutFromAPlace = async (
    things: readonly PaneSpec[],
    onPage: Rect,
  ): Promise<readonly PaneId[]> => {
    const desk = await props.host.surfaces?.desk().catch(() => undefined);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const rect = desk === undefined ? onPage : pageOnDesk(desk.console, viewport, onPage);
    const session = things.flatMap((spec) => ("sessionId" in spec ? (spec.sessionId ?? []) : []));
    const set = await pressedSets.setOut({
      things,
      from: { rect, rises: true },
      session: session[0],
    });
    return set.panes;
  };
  const pressedSets = createPressedSets({
    tiler,
    outside: outsidePanes,
    openInside,
    keptInside: staysInside,
    act,
    backBeside: (pane) => settingPanes.putAway(pane),
  });
  const stance = followStance(props.host.stance);
  const standsNow = (): SteadStands => (profile.worksBehind ? stance().stands : "in-front");
  const homeOfTheFeed = (): ShellSeams => (steadHome()?.shell as ShellSeams | undefined) ?? shell;
  const settingPane = (id: string): ShownThing | undefined => {
    const pane = tiler.findPane((spec) => settingShownBy(spec)?.id === id);
    const spec = pane === undefined ? undefined : tiler.spec(pane);
    return pane === undefined || spec === undefined
      ? undefined
      : { pane, spec, outside: tiler.isOutside(pane) };
  };
  const heMoves = (listener: (moved: HeMoved) => void): (() => void) => {
    const stops = [
      listenInEveryWindow("focus", (event) => {
        if (event.currentTarget !== null)
          listener({ to: "window", realm: event.currentTarget as Window });
      }),
      props.host.pauses?.onForegroundMoved(({ ours }) => {
        const realm = ours ? openWindows().find(holdsFocus) : undefined;
        if (!ours) listener({ to: "elsewhere" });
        else listener(realm === undefined ? { to: "companion" } : { to: "window", realm });
      }),
    ];
    return () => {
      for (const stop of stops) stop?.();
    };
  };
  const reachProject = async (identity: string): Promise<ProjectReach | undefined> => {
    const active = steadHome()?.activeProject();
    if (active?.workspace === identity && active.store !== undefined)
      return { store: active.store, adopt: () => undefined };
    const server = await props.visits?.visit(identity);
    if (server === undefined) return undefined;
    return {
      store: server.store,
      adopt: (settings) => {
        const owner = visitedShells().find((visited) => visited.identity === identity)?.shell;
        if (owner !== undefined)
          yard.own(
            settings.map((setting) => setting.id),
            owner,
          );
      },
    };
  };
  const acceptGrantsHeld = async (creature: string, routineId: string): Promise<string> => {
    const home = homeOfTheFeed();
    const held = props.needsYou
      .items()
      .find(
        (item) =>
          item.kind === "chore" &&
          item.workspace === home.workspace &&
          item.creature === creature &&
          item.routineId === routineId,
      );
    if (held?.kind !== "chore" || held.digest === null) return feedWords.answeredInItsWindow;
    return acceptHeldChore(home, { creature, routineId, digest: held.digest });
  };
  const answerRepairQuestion = async (
    creature: string,
    questionId: string,
    choice: PromiseChoiceId,
    model?: ModelCandidate,
  ): Promise<string> => {
    const answer = model === undefined ? { choice } : { choice, model };
    const answered = await answerUpkeepQuestion(
      homeOfTheFeed().client,
      creature,
      questionId,
      answer,
    );
    return answered.ok ? answered.done : answered.reason;
  };
  const lookingAt = (session: string): boolean => {
    if (standsNow() !== "in-front") return false;
    const home = presentedHome();
    if (home?.kind === "conversation" && home.sessionId === session) return true;
    const pane = paneShowing(session);
    return pane !== undefined && (tiler.isOutside(pane) || shownRects().has(pane));
  };
  const feedItems = createMemo((): FeedItems | undefined => {
    const store = props.feedItems;
    if (store === undefined) return undefined;
    onCleanup(store.lookWith(lookingAt));
    const acts = createFeedActs({
      store,
      picks: () => feedPicks,
      answering: {
        homeStore: () => homeOfTheFeed().store,
        approveKey: () => shell.keys.chord("ask.approve"),
        acceptGrants: acceptGrantsHeld,
        answerQuestion: answerRepairQuestion,
      },
      setOutSet,
      takeInSet,
      bringSetForward,
      paneShowing: settingPane,
      paneOfRealm: (realm) => outsidePanes.paneAt(realm.document.documentElement),
      heMoves,
      holdForAPress: settingPanes.holdForAPress,
      keepOffTheRail: settingPanes.keepOffTheRail,
      reachProject,
    });
    return feedItemsOf({
      store,
      acts,
      picks: () => feedPicks,
      stands: standsNow,
      readAsks: async (project) => {
        if (project === null) return homeOfTheFeed().client.asks();
        const active = steadHome()?.activeProject();
        if (active?.workspace === project && active.shell) return active.shell.client.asks();
        const server = await props.visits?.visit(project);
        return server?.client.asks() ?? [];
      },
      pauses: props.host.pauses,
    });
  });
  const feedKeys = createFeedKeys(() => {
    if (!keyboard.restore()) keyboard.returnHome();
  });
  const feedInTheConsole = (): FeedItems | undefined => {
    const feed = steadIsTheFront ? feedItems() : undefined;
    return feed?.store.standing() === "unserved" ? undefined : feed;
  };
  const lookingAtColumn = lookingAtFeed(
    createMemo(
      () =>
        standsNow() === "in-front" &&
        feedInTheConsole()
          ?.store.items()
          .some((item) => item.seenAt === null) === true,
    ),
    props.host.pauses,
  );
  const heldOnTheFeed = createMemo((): ReadonlySet<string> | undefined => {
    const feed = feedInTheConsole();
    if (feed === undefined) return undefined;
    const held = [...feed.store.items(), ...feed.store.history()];
    return new Set(held.flatMap((item) => settingsOfItsSet(item)));
  });
  const besideTheHub = createMemo((): readonly YardSetting[] => {
    const held = heldOnTheFeed();
    const beside = settingPanes.beside();
    if (held === undefined || yard.control.railActive()) return beside;
    return beside.filter((setting) => reaches(setting.shown, "unfold") || !held.has(setting.id));
  });
  const standsOutAsAWindow = (settingId: string): boolean => {
    tiler.version();
    const unfoldedBeside = (setting: YardSetting): boolean =>
      setting.id === settingId && reaches(setting.shown, "unfold");
    return settingPane(settingId) !== undefined || settingPanes.beside().some(unfoldedBeside);
  };
  const smallStead = followSmallStead({
    port: props.host.smallStead,
    worksBehind: profile.worksBehind,
    palette: {
      shortcut: (event) => paletteShortcut(event, keys),
      open: (mode) => {
        if (!disposed && overlay() === undefined)
          target.openPalette(mode === "commands" ? "/" : undefined);
      },
    },
    stands: standsNow,
    resident: () => {
      const scope = steadHome();
      if (scope === undefined) return props.prepareSteadHome === undefined ? shell : undefined;
      return shellForStead(shell, scope);
    },
    feed: feedItems,
    standsOut: standsOutAsAWindow,
    steadSpec: () => {
      const pane = tiler.findPane((spec) => spec.kind === steadPane.kind);
      const spec = pane === undefined ? undefined : tiler.spec(pane);
      return spec?.kind === steadPane.kind ? (spec as SteadSpec) : undefined;
    },
    quiet: () => props.notifications?.quiet()?.reason,
    companion: props.host.companion,
    backdrop: () => (wardrobe.wearing() ?? keyworkNight).tokens.background,
    storage,
    say,
  });
  const closePane = (pane: PaneId): Verdict => {
    const home = placePanes.returning(pane);
    if (home === undefined) {
      settingPanes.closing(pane);
      return tiler.close(pane);
    }
    void home.then(() => {
      if (tiler.spec(pane) === undefined) return;
      settingPanes.closing(pane);
      act(tiler.close(pane));
    });
    return { ok: true };
  };
  const enterFromTheYard = (setting: YardSetting, way: PanelWay): void => {
    if (way === "unfold" && standsAsHub() && settingPanes.setOutByHand(setting)) return;
    yard.enter(setting, way);
  };
  createEffect(on(yard.control.railActive, returnOutside, { defer: true }));
  const reshape = (verb: () => Verdict, otherwise?: string): void => {
    if (focusedPaneHub()) say(refusalNotices.yardArranges(keys.describe(yardToggleActionId)));
    else if (onTheGround()) say(frontWords.arranges);
    else if (standsAsHub()) say(roomNotices.arrangesItself(keys.describe(panesInsideActionId)));
    else act(verb(), otherwise);
  };
  const focusToward = (direction: Direction): void => {
    const verdict = arrangesItself()
      ? tiler.focusShownToward(direction, screen(), shownRects())
      : tiler.focusToward(direction, screen());
    if (verdict.ok) act(verdict);
    else
      outsidePanes.focusAcross(direction, () =>
        act(verdict, refusalNotices.nothingToward(direction)),
      );
  };
  const focusedDockSide = (): DockSide | undefined => {
    const pane = tiler.focused();
    return pane === undefined ? undefined : tiler.layout.dockSideOf(pane);
  };
  const resizeRefusal = (delta: number): string => {
    if (focusedDockSide() !== undefined)
      return refusalNotices.resizesWithItsDock(keys.describe("dock.grow"));
    return tiler.layout.mainCount() > 1
      ? refusalNotices.atItsLimit(delta)
      : refusalNotices.fillsTheMain;
  };
  const closeAgainLine = (reason: string): string =>
    refusalNotices.closeAgain(reason, keys.describe("pane.close"));
  const closeGuardedPane = async (pane: PaneId): Promise<void> => {
    const held = await closeGate.holdBack(pane, (reason) => readingMs(closeAgainLine(reason)));
    if (held === undefined) act(closePane(pane));
    else say(closeAgainLine(held));
  };
  const holdsItsOwnTalk = (pane: PaneId): boolean => {
    const spec = tiler.spec(pane);
    return spec?.kind === "conversation" && chosen.isOwnConversation(spec.sessionId ?? "");
  };
  const requestClosePane = (pane: PaneId): void => {
    if (seatedOnTheGround("ground") === pane) say(frontWords.townStays);
    else if (seatedOnTheGround("conversation") === pane && holdsItsOwnTalk(pane))
      say(frontWords.talkStays);
    else if (closeGate.guards(pane)) void closeGuardedPane(pane);
    else act(closePane(pane));
  };
  const closeFocusedPane = (): void => {
    const pane = tiler.focused();
    if (pane === undefined) act(tiler.closeFocused());
    else requestClosePane(pane);
  };

  const target: ActionTarget = {
    requestOnboarding: () => (steadHome()?.shell.onboarding ?? onboarding).request(),
    toggleCompanion: () => void companion.toggle()?.toggle(),
    switchCompanion: companion.switchTo,
    toggleCompanionStead: companion.toggleStead,
    toggleSmallStead: () => {
      smallStead.switchOnOrOff();
      say(smallStead.switchedOn() ? smallSteadWords.on : smallSteadWords.off);
    },
    goHome: () => {
      if (props.goHome !== undefined) return props.goHome();
      say(props.home === true ? homeWords.already : homeWords.none);
    },
    toggleFrontLayout: () => {
      if (!steadIsTheFront || props.home !== true) return say(frontWords.notHere);
      const next = front.layout() === "ground" ? "tiles" : "ground";
      front.choose(next);
      say(frontWords[next]);
    },
    closePane: closeFocusedPane,
    zoomPane: () => reshape(() => tiler.zoom(), refusalNotices.nothingFocused),
    floatPane: () => reshape(floatFocused, refusalNotices.nothingFocused),
    shelvePane: () => reshape(() => tiler.shelve(), refusalNotices.nothingFocused),
    returnFromShelf: () => reshape(() => tiler.returnFromShelf(screen())),
    pinPane: () => reshape(() => tiler.pin(), refusalNotices.nothingFocused),
    toggleConsoleRoom: room.toggle,
    togglePaneOutside: outsidePanes.togglePaneOutside,
    bringPanesInside: outsidePanes.bringPanesInside,
    toggleOutsideSpread: outsidePanes.toggleOutsideSpread,
    toggleOutsideHints: outsidePanes.toggleOutsideHints,
    sendPaneBehind: outsidePanes.sendPaneBehind,
    dealPanesOutside: outsidePanes.dealPanesOutside,
    focusAcrossLayers: () => reshape(() => tiler.focusAcrossLayers(screen())),
    rotatePane: () => reshape(() => tiler.rotate(screen()), refusalNotices.nothingToRotate),
    focusToward,
    focusOrdinal: (ordinal) =>
      act(tiler.focusOrdinal(ordinal), refusalNotices.noPaneNumbered(ordinal)),
    movePane: (direction) => {
      if (outsidePanes.stepFocused(direction)) return;
      reshape(() => tiler.move(direction, screen()), refusalNotices.cannotMove(direction));
    },
    cyclePane: () => reshape(() => tiler.cycle(screen())),
    dockPane: (side) =>
      reshape(() => tiler.dock(side, screen()), refusalNotices.alreadyDocked(side)),
    resizeDock: (delta) =>
      reshape(
        () => tiler.resizeDock(delta, screen()),
        refusalNotices.notDocked(keys.describe(delta > 0 ? "pane.grow" : "pane.shrink")),
      ),
    resizePane: (delta) => {
      if (outsidePanes.resizeFocused(delta)) return;
      reshape(() => tiler.resizePane(delta, screen()), resizeRefusal(delta));
    },
    summon: (kind, argument) => void summon(definitionOf(kind), argument),
    paneAction: (action, argument) => {
      if (yard.panels.deliver(action, argument)) return;
      const id = tiler.focused();
      if (id !== undefined) deliverToPane(id, action, argument);
    },
    openPaneCommands,
    answerAsk: answerFocusedAsk,
    toggleQuiet: () => void toggleFocusedQuiet(),
    toggleHelp: () =>
      overlay()?.kind === "help" ? setOverlay(undefined) : openOverlay({ kind: "help" }),
    openPalette: (query) => {
      const remembered =
        query === undefined || query === "/" || query === ">"
          ? rememberedPalettes.get(paletteModeOf(query ?? ""))
          : undefined;
      openOverlay({
        kind: "palette",
        query: remembered === undefined ? query : undefined,
        remembered,
        scope: yard.panels.kindAt(focusedIn(pressedIn)) ?? focusedKind(),
      });
    },
    trustWorkspace: () => void trust.accept(),
    toggleMark: toggleFocusedMark,
    clearMarks,
    turnOverPane: () => {
      const panel = yard.panels.inside();
      const pane = panel === undefined ? tiler.focused() : satellitePaneId({ id: panel });
      if (pane === undefined) say(windowThemeWords.nothingFocused);
      else turnOver(pane);
    },
    toggleCreatureThemes: () => {
      const may = !creatureThemes.mayChoose();
      creatureThemes.allow(may);
      say(may ? windowThemeWords.creaturesMay : windowThemeWords.creaturesMayNot);
    },
    nextNeedsYou: () => {
      if (jumps.next() === undefined) say("nothing needs you");
    },
    returnFromNeedsYou: () => {
      if (!jumps.back()) say("no needs-you jump to go back from");
    },
    toggleNeedsYouStrip: () => {
      const shown = strip.toggle();
      say(
        topBar.mode() === "attention"
          ? stripBesideTheTopBarNotice(shown)
          : stripNotice(shown, keys.describe("needs-you.summon")),
      );
    },
    switchTopBar: (argument) => {
      const mode = topBarChoice(argument, topBar.mode());
      if (mode === undefined) return say(topBarUsage);
      topBar.choose(mode);
      say(topBarNotices[mode]);
    },
    focusYardRail: () => {
      leaveForTheConsole();
      yard.control.focusRail();
    },
    focusFeed: () => {
      if (feedInTheConsole() === undefined) return say(noFeedHere);
      if (feedKeys.active()) return feedKeys.leave();
      leaveForTheConsole();
      feedKeys.enter();
    },
    goToNeedingOnFeed: () => {
      const feed = feedInTheConsole();
      if (feed === undefined) return say(noFeedHere);
      const needing = feed.acts.goToNeedingHim();
      if (needing === undefined) return say(nothingNeedsHim);
      leaveForTheConsole();
      feedKeys.enter(needing.id);
    },
    toggleYard: yard.control.toggle,
    toggleYardTrail: yard.control.toggleView,
    walkYardTrail: yard.walk,
  };

  onCleanup(followActivations(props.host, { workspace: props.workspace, show: jumps.toTrigger }));
  onCleanup(props.host.onTopBarChosen((mode) => target.switchTopBar(mode)));
  createEffect(
    on(steadHome, (scope) => {
      if (scope !== undefined && scope.shell.workspace !== props.workspace) {
        onCleanup(
          followActivations(props.host, {
            workspace: scope.shell.workspace,
            show: jumps.toTrigger,
          }),
        );
      }
    }),
  );
  const companionHost = props.host.companion;
  if (companionHost !== undefined) {
    createEffect(
      on(steadHome, (scope) => {
        if (scope === undefined && props.prepareSteadHome !== undefined) return;
        const resident = scope === undefined ? shell : shellForStead(shell, scope);
        const waiting = () =>
          props.needsYou.items().filter((item) => item.workspace === resident.workspace);
        followCompanion({
          controller: companion,
          stead: smallStead.asTheStead ?? steadBeside,
          items: feedItems,
          hatch: () => {
            target.requestOnboarding();
            target.summon(steadPane.kind);
          },
          onboarding: () => onboarding.active() !== undefined,
          host: companionHost,
          store: resident.store,
          feed: resident.feed,
          currentSession: resident.currentSession,
          approveKey: () => resident.keys.chord("ask.approve"),
          openSession: (sessionId) => resident.sessions.openSession(sessionId),
          chores: () => heldChoresAmong(waiting()),
          decided: () => decidedAmong(waiting()),
          needsYou: waiting,
          quiet: () => (props.notifications?.quiet() ?? null) !== null,
          creatures: () => resident.client.creatures(),
          creature: (slug) => resident.client.creature(slug),
          openChores: () => resident.openPane({ kind: "chores" }),
          overturn: (recordId) => overturnStanding(resident.client, props.needsYou, recordId),
          acceptChore: (chore) => acceptHeldChore(resident, chore),
          say,
        });
      }),
    );
  }

  const creatures = createMemo(() => {
    if (!steadIsTheFront) return;
    const home = homeOfTheFeed();
    return createFeedCast({ creatures: () => home.client.creatures() });
  });
  createEffect(() => creatures()?.reread(props.store.surfaces.state.bots.map((bot) => bot.name)));
  const creatureName = (slug: string) =>
    shell.creatureNames?.nameOf(slug) ?? creatures()?.who(slug)?.name ?? slug;
  const surfaceSeams: SurfaceCommandSeams = {
    creatureName: steadIsTheFront ? creatureName : undefined,
    store: props.store,
    keys: shell.keys,
    workingSession: workingSession(shell, focusedSession()),
    summon: summonThen,
    showBotSession: (name) => {
      const pane = tiler.findPane(
        (spec) => spec.kind === "conversation" && props.store.summary(spec.sessionId)?.bot === name,
      );
      if (pane !== undefined) act(tiler.focus(pane));
      return pane !== undefined;
    },
    openSession: (sessionId) => shell.sessions.openSession(sessionId),
    reopen: () => props.host.restartServer(props.workspace),
    say,
  };
  for (const [name, action] of Object.entries(appActions)) {
    const command = actionCommand(name, action, { shell, target, keys });
    if (command !== undefined) registry.register(command);
  }
  for (const command of surfaceCommands(surfaceSeams)) registry.register(command);
  registry.register({
    name: reconnectCommand,
    description: "find this workspace's server again, or start one",
    run: () => void reconnect(),
  });
  registry.addSource(() => botJumps(surfaceSeams));
  registry.addSource(() => {
    const town = seatedOnTheGround("ground");
    if (town === undefined) return [];
    const actions: Array<[string, { command: ActionCommand }]> = Object.entries(townViewActions);
    const project = steadPane.localActions?.["stead.project"]?.command;
    if (project && steadHome()?.openProject) actions.push(["stead.project", { command: project }]);
    return actions.map(([action, { command }]) => ({
      name: command.name,
      description: command.description,
      aliases: command.aliases,
      ...(command.label !== undefined && { label: command.label }),
      get shortcut() {
        const key = keys.describe(action);
        return key ? `town · ${key}` : undefined;
      },
      run: () => {
        if (seatedOnTheGround("ground") === town) deliverToPane(town, action);
      },
    }));
  });
  registry.addSource(() =>
    wardrobe.choices().map((choice) => ({
      name: `theme-${choice.name}`,
      description: `wear ${choice.name} (${choice.source} theme)`,
      run: () => {
        const refusal = wardrobe.wear(choice.name);
        if (refusal !== undefined) say(refusal);
      },
    })),
  );
  registry.addSource(() =>
    [...tiler.slots(screen()), ...away()].map((slot) => ({
      name: `go-${slot.id}`,
      label: titleOf(slot),
      aliases: slot.spec.kind === steadPane.kind ? ["town", steadPane.kind] : [slot.spec.kind],
      description: "jump to this pane",
      jump: true as const,
      run: () => act(tiler.focus(slot.id)),
    })),
  );
  registry.register(
    markCommand({
      panes: () =>
        [...tiler.slots(screen()), ...away()].flatMap((slot) =>
          attire.dressable(slot.id) ? [{ id: slot.id, title: titleOf(slot) }] : [],
        ),
      marked: marks.has,
      toggle: (paneId) => say(toggleMark(paneId)),
      toggleFocused: toggleFocusedMark,
      shortcut: () => keys.describe("pane.mark"),
      say,
    }),
  );

  const onKeyDown = (event: KeyboardEvent): void => {
    if (outsidePanes.heardWhileLettered(event)) return;
    if (overlay() !== undefined || event.defaultPrevented) return;
    if (steadIsTheFront && typedInTheConsole(event)) keepTheKeysInTheConsole();
    const eventTarget = keyTargetOf(event);
    if (
      (event.key === "Enter" || event.key === " ") &&
      isElement(eventTarget) &&
      eventTarget.closest("[data-native-activation] button") !== null
    )
      return;
    if (isElement(eventTarget) && !workspaceOwnsKey(workspaceRoot, eventTarget)) return;
    if (isElement(eventTarget) && eventTarget.closest("[data-keys-owned]") !== null) {
      if (!feedKeys.active() || !eventTarget.closest(".kw-feed-items") || isTextField(eventTarget))
        return;
      const mode = paletteShortcut(event, keys);
      if (mode !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        invokePressed(`palette.${mode}`, eventTarget);
      }
      return;
    }
    const chords = chordsOfKey(event);
    if (chords.length === 0) return;
    const panel = yard.panels.kindAt(eventTarget);
    const presented = presentedHome()?.kind;
    const focus = keyFocusOf(
      panel ?? presented ?? focusedKind(),
      event.target,
      keymap,
      panel !== undefined || presented !== undefined || focusedSlotHolds(eventTarget),
    );
    const result = keymap.press(chords, performance.now(), focus.scope, focus.typing, event.repeat);
    showLeader();
    if (result.type === "pass" || leftToThePlatform(result, event.target)) return;
    const itsPanesEscape =
      result.type === "action" &&
      steadIsTheFront &&
      panel === undefined &&
      presented === undefined &&
      isBareEscape(event) &&
      localToTheFocusedPane(result.action);
    if (itsPanesEscape && !takenByTheFocusedPane(result.action)) return;
    event.preventDefault();
    event.stopPropagation();
    if (itsPanesEscape) return;
    if (result.type === "action") invokePressed(result.action, eventTarget);
    else if (result.type === "cancelled") sayLeaderMissed(chords[0]);
  };
  const localToTheFocusedPane = (action: string): boolean => {
    const spec = tiler.focusedSpec();
    return spec !== undefined && definitionOf(spec.kind).localActions?.[action] !== undefined;
  };
  const takenByTheFocusedPane = (action: string): boolean => {
    const pane = tiler.focused();
    return pane !== undefined && deliverToPane(pane, action);
  };
  const typedInTheConsole = (event: KeyboardEvent): boolean =>
    isElement(event.target) && documentOf(event.target) === document;
  const escapeLeavesForTheStead = (event: KeyboardEvent): void => {
    if (!isBareEscape(event) || event.defaultPrevented || overlay() !== undefined) return;
    if (isTextField(keyTargetOf(event))) return;
    if (giveKeysToTheStead()) event.preventDefault();
  };
  const keepTheKeysInTheConsole = (): void => {
    if (overlay() !== undefined || leftOutside !== undefined || yard.control.railActive()) return;
    const focused = tiler.focused();
    if (focused === undefined || !tiler.isOutside(focused)) return;
    const inside = (pane: PaneId): boolean =>
      tiler.spec(pane) !== undefined && !tiler.isOutside(pane);
    const held = tiler.layout.recentlyFocused().find(inside) ?? tiler.panes().find(inside);
    if (held !== undefined) act(tiler.focus(held));
  };
  const invokePressed = (action: string, pressed: EventTarget | null): void => {
    pressedIn = isElement(pressed) ? pressed : document;
    try {
      appActions[action]?.invoke(target);
    } finally {
      pressedIn = document;
    }
  };
  const focusedSlotHolds = (element: EventTarget | null): boolean =>
    isElement(element) && groundOf(tiler.focused())?.contains(element) === true;
  const leftToThePlatform = (result: KeymapResult, typedInto: EventTarget | null): boolean =>
    result.type === "action" &&
    result.action === "ask.approve" &&
    isTextField(typedInto) &&
    !askWaitsInReach();
  let leaderLapse: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(leaderLapse));
  const showLeader = (): void => {
    clearTimeout(leaderLapse);
    const now = performance.now();
    setLeaderArmed(keymap.armed(now));
    setChaining(keymap.chaining(now));
    const lapse = keymap.armedUntil(now);
    if (lapse !== undefined) leaderLapse = setTimeout(showLeader, lapse - now + 1);
  };
  const endChain = (): void => {
    keymap.disarm();
    showLeader();
  };
  const sayLeaderMissed = (pressed: Chord | undefined): void => {
    if (pressed === undefined || pressed.name === "escape") return;
    const help = keys.describe("help.toggle");
    const missed = `${keys.leader()} ${formatChord(pressed)} does nothing here`;
    say(help === undefined ? missed : `${missed} · ${help} lists every key`);
  };
  const showOrdinalsWhileHeld = (event: KeyboardEvent): void => {
    setOrdinalsShown(holdsModifiersOf(event, keys.describeAll("focus.pane1")));
  };

  const focusPaneHolding = (element: Element): void => {
    const pane = paneIdOf(element);
    if (pane === undefined || pane === tiler.focused() || tiler.spec(pane) === undefined) return;
    act(tiler.focus(pane));
  };
  const followKeyboard = (event: FocusEvent): void => {
    if (isElement(event.target)) focusPaneHolding(event.target);
  };

  const applyGesture = (intent: PointerIntent): void => {
    if (intent.type === "focus") act(tiler.focus(intent.id));
    else if (onTheGround()) return;
    else if (intent.type === "resize") act(tiler.resizeSeam(intent.handle, intent.ratio, screen()));
    else if (intent.type === "place") act(tiler.placeFloat(intent.id, intent.rect, screen()));
    else act(tiler.send(intent.id, intent.zone, screen()));
  };

  onMount(() => {
    onCleanup(listenForKeys(onKeyDown));
    onCleanup(listenInEveryDocument("pointerdown", endChain, true));
    onCleanup(listenInEveryDocument("compositionstart", endChain, true));
    onCleanup(listenInEveryDocument("keydown", showOrdinalsWhileHeld, true));
    onCleanup(listenInEveryDocument("keyup", showOrdinalsWhileHeld, true));
    onCleanup(listenInEveryWindow("blur", () => setOrdinalsShown(false), true));
    onCleanup(listenInEveryDocument("focusout", catchFallingFocus, true));
    onCleanup(sendStrayKeysHome({ takeHome: takeStrayKeyHome }));
    onCleanup(listenInEveryWindow("keydown", escapeLeavesForTheStead));
    window.addEventListener("focus", keepTheKeysInTheConsole);
    onCleanup(() => window.removeEventListener("focus", keepTheKeysInTheConsole));
    if (workspaceRoot !== undefined) onCleanup(holdKeysWherePressed(workspaceRoot));
    onCleanup(keyboard.routeToPanes(focusPaneHolding));
    if (stage === undefined) return;
    onCleanup(followKeyboardInPanes(stage, followKeyboard));
    setGestures(bindPointerGestures(stage, { scene: () => scene(), apply: applyGesture }));
    const measure = (): void => {
      if (stage === undefined || stage.clientWidth === 0 || stage.clientHeight === 0) return;
      setScreen({ width: stage.clientWidth, height: stage.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(measure);
      observer.observe(stage);
      onCleanup(() => observer.disconnect());
    }
    if (tiler.panes().length === 0) firstLayout();
    else restorePanes();
    if (onTheGround() && insideSlots().some((slot) => slot.spec.kind === "conversation"))
      void learnTheirOwnConversations();
    createEffect(keepTheGroundStanding);
    void settingPanes
      .restore()
      .catch(() => undefined)
      .then(room.restored);
  });

  let seatingTheTalk = false;
  const keepTheGroundStanding = (): void => {
    if (!onTheGround()) return;
    const standing = standingInTheHub();
    if (!standing.some((slot) => slot.spec.kind === steadPane.kind))
      untrack(() => tiler.summon({ kind: steadPane.kind }, screen()));
    if (seatingTheTalk || standing.some((slot) => slot.spec.kind === "conversation")) return;
    seatingTheTalk = true;
    void seatTheChosenConversation().finally(() => {
      seatingTheTalk = false;
    });
  };
  const seatTheChosenConversation = async (): Promise<void> => {
    const creatures = (await creaturesListed(props.client)) ?? [];
    for (const each of creatures)
      if (each.conversation !== null) chosen.own(each.slug, each.conversation);
    const creature = creatures.find((each) => each.slug === chosen.creature()) ?? creatures[0];
    if (disposed || creature === undefined) return;
    const conversation = creature.conversation ?? (await conversationOf(creature.slug));
    if (disposed || conversation === undefined || !onTheGround()) return;
    chosen.own(creature.slug, conversation);
    if (seatedOnTheGround("conversation") === undefined) shell.sessions.openSession(conversation);
  };
  const learnTheirOwnConversations = async (): Promise<void> => {
    for (const each of (await creaturesListed(props.client)) ?? []) {
      if (each.conversation !== null) chosen.own(each.slug, each.conversation);
    }
  };
  const conversationOf = async (creature: string): Promise<string | undefined> => {
    const detail = await Promise.resolve()
      .then(() => props.client.creature(creature))
      .catch(() => undefined);
    return detail === undefined || "refused" in detail
      ? undefined
      : detail.conversation || undefined;
  };
  const firstLayout = (): void => {
    if (profile.startup === "creature") {
      if (!props.home) tiler.summon({ kind: "tree" }, screen());
      act(tiler.summon({ kind: "stead" }, screen()));
      if (props.home && !onTheGround()) void openFirstHomeConversation();
      return;
    }
    tiler.summon({ kind: "tree" }, screen());
    const sessionId = props.store.state.summaries[0]?.id;
    act(tiler.open({ kind: "conversation", sessionId }, screen()));
  };
  const openFirstHomeConversation = async (): Promise<void> => {
    const creatures = await creaturesListed(props.client);
    const conversation = creatures?.find((creature) => creature.conversation)?.conversation;
    if (!disposed && conversation != null) shell.sessions.openSession(conversation);
  };
  const restorePanes = (): void => {
    for (const id of tiler.panes()) {
      const spec = tiler.spec(id);
      if (spec !== undefined) definitionOf(spec.kind).onRestore?.(spec, shell);
    }
    if (profile.startup === "creature") void summonSteadOnce();
  };
  const summonSteadOnce = async (): Promise<void> => {
    const key = steadSummonStorageKey(props.workspace);
    const facts = () => ({
      steadShowing: tiler.findPane((spec) => spec.kind === "stead") !== undefined,
      summonedAt: steadSummonedAt(storage, key),
    });
    if (!steadSummonWanted({ ...facts(), creatures: [] })) return;
    const creatures = await creaturesListed(props.client);
    if (disposed || !steadSummonWanted({ ...facts(), creatures })) return;
    const outcome = tiler.summon({ kind: "stead" }, screen());
    if (outcome.ok) recordSteadSummoned(storage, key, new Date().toISOString());
    act(outcome);
  };

  createEffect(() => {
    tiler.version();
    tiler.placements();
    storage?.setItem(storageKey, JSON.stringify(tiler.snapshot()));
  });
  createEffect(on(tiler.version, settleKeyboardSoon, { defer: true }));

  const titleOf = (slot: Pick<PaneSlot, "spec">): string => paneTitle(slot.spec);
  const titleOfPane = (id: PaneId): string => {
    const spec = slots().find((held) => held.id === id)?.spec ?? tiler.spec(id);
    return spec === undefined ? "" : titleOf({ spec });
  };
  const lifecycleOf = (slot: PaneSlot): LifecycleState =>
    definitionOf(slot.spec.kind).lifecycle?.(slot, shell) ?? "idle";
  const adornmentsOf = (slot: PaneSlot) =>
    definitionOf(slot.spec.kind).adornments?.(slot.spec, shell) ?? {};
  const showContext = (sessionId: string): void => {
    const spec = { kind: "context", sessionId } as const;
    act(tiler.summon(spec, screen()));
    const shown = tiler.findPane((candidate) => candidate.kind === "context");
    if (shown !== undefined) tiler.bind(shown, spec);
  };
  const gaugeOpener = (slot: PaneSlot): (() => void) | undefined => {
    const sessionId = sessionOfPane(slot.id);
    if (sessionId === undefined || slot.spec.kind === "context") return undefined;
    return () => showContext(sessionId);
  };

  const insideSlots = (): PaneSlot[] => {
    tiler.version();
    const focused = tiler.focused();
    return tiler
      .panes()
      .filter((id) => !tiler.isOutside(id))
      .flatMap((id) => {
        const spec = tiler.spec(id);
        const spawnRank = tiler.layout.spawnRank(id);
        const rect = { x: 0, y: 0, ...screen() };
        return spec === undefined ? [] : [{ id, spec, rect, focused: id === focused, spawnRank }];
      });
  };
  const standingInTheHub = (): PaneSlot[] =>
    insideSlots().filter((slot) => !tiler.layout.isShelved(slot.id));
  const hubThreadPane = (): PaneId | undefined => {
    const thread = room.thread();
    return (thread === undefined ? undefined : paneShowing(thread)) ?? hubConversation();
  };
  const ground = createMemo(() =>
    onTheGround()
      ? groundStanding(
          standingInTheHub(),
          screen(),
          hubThreadPane(),
          tiler.layout.recentlyFocused(),
        )
      : undefined,
  );
  const seats = createMemo(() => groundSeats(screen()));
  const seatedOnTheGround = (seat: GroundSeat): PaneId | undefined => {
    const standing = ground();
    return standing?.slots.find((slot) => standing.seatOf.get(slot.id) === seat)?.id;
  };
  createEffect(() => {
    const pane = seatedOnTheGround("conversation");
    const spec = pane === undefined ? undefined : tiler.spec(pane);
    const creature =
      spec?.kind === "conversation" ? props.store.summary(spec.sessionId) : undefined;
    if (creature?.bot !== undefined) chosen.choose(creature.bot);
  });
  const besideTaken = (): boolean => seatedOnTheGround("beside") !== undefined;
  const tabbedBeside = (): boolean => (ground()?.tabs.length ?? 0) > 0;
  const windowsOverTheGround = (): boolean => onTheGround() && tiler.outside().length > 0;
  const townGround = (): TownGround | undefined => {
    if (!onTheGround()) return undefined;
    const room = townRoom(seats(), besideTaken(), {
      tabbed: tabbedBeside(),
      windowsOver: windowsOverTheGround(),
    });
    return { room };
  };
  const keptOnPage = (): GroundKept | undefined => {
    if (!onTheGround()) return undefined;
    const kept = groundKept(seats(), besideTaken(), screen(), tabbedBeside());
    const { left, top } = stage?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const onPage = (rect: Rect): Rect => ({ ...rect, x: rect.x + left, y: rect.y + top });
    return {
      hub: onPage(kept.hub),
      keepFree: kept.keepFree.map(onPage),
      foot: kept.foot === undefined ? undefined : onPage(kept.foot),
    };
  };
  const hub = createMemo(
    (): (ConversationHub & { readonly tabsAt?: Rect | undefined }) | undefined => {
      const standing = ground();
      if (standing !== undefined)
        return { slots: standing.slots, tabs: standing.tabs, tabsAt: standing.tabsAt };
      if (focusedPaneHub()) {
        return conversationHub(tiler.slots(screen()), screen(), hubConversation());
      }
      return standsAsHub() ? hubColumn(standingInTheHub(), screen(), hubThreadPane()) : undefined;
    },
  );
  const slots = createMemo(() => hub()?.slots ?? tiler.slots(screen()));
  const hubTabs = () => hub()?.tabs ?? [];
  const tabbedAway = (id: PaneId): boolean => {
    const shown = hub();
    return shown !== undefined && tabbedOut(shown, id);
  };
  const scene = createMemo((): Scene => {
    const tiled = { ...tiler.scene(screen()), seamReach: gapSeamReach(gapCells(), rootRemPx()) };
    if (!arrangesItself()) return tiled;
    return { ...tiled, rects: new Map(slots().map((slot) => [slot.id, slot.rect])), seams: [] };
  });
  const pointer = () => gestures()?.state() ?? { phase: "idle" };
  const activeSeam = () => {
    const state = pointer();
    return state.phase === "resizing" ? state.seam : undefined;
  };
  const dragging = () => {
    const state = pointer();
    return state.phase === "dragging" ? state : undefined;
  };
  const dropZones = () => Object.entries(dropZoneRects(scene())) as [DropZone, Rect][];
  const restingOutOfTheWay = (): PaneSlot[] => {
    const shown = slots().map((slot) => slot.id);
    return insideSlots()
      .filter((slot) => !shown.includes(slot.id))
      .map((slot) => ({ ...slot, focused: false }));
  };
  const benched = createMemo((): PaneSlot[] => {
    if (focusedPaneHub()) return [];
    if (standsAsHub() || onTheGround()) return restingOutOfTheWay();
    return tiler.shelf(screen()).map(({ id, spec, spawnRank }) => ({
      id,
      spec,
      spawnRank,
      focused: false,
      rect: { x: 0, y: 0, ...screen() },
    }));
  });
  const waitingOnTheShelf = (): ShelfEntry[] => {
    const entries = tiler.shelf(screen());
    return standsAsHub() || onTheGround()
      ? entries.filter((entry) => entry.why === "shelved")
      : entries;
  };
  const onShelf = (id: PaneId): boolean => benched().some((slot) => slot.id === id);
  const away = createMemo((): PaneSlot[] => {
    tiler.version();
    return untrack(() => tiler.outside()).map(({ id, spec, spawnRank, focused }) => ({
      id,
      spec,
      spawnRank,
      focused,
      rect: { x: 0, y: 0, ...screen() },
    }));
  });
  const standsOutside = (id: PaneId): boolean => away().some((slot) => slot.id === id);
  const hiddenFromTheStage = (id: PaneId): boolean =>
    tabbedAway(id) || onShelf(id) || standsOutside(id);
  const paneFacts = (pane: PaneId): PaneFacts => {
    const slot = slotOf(pane);
    if (slot === undefined) return { title: "", hueRank: 0, state: "idle" };
    const hueRank = adornmentsOf(slot).hueRank ?? slot.spawnRank;
    return {
      title: titleOf(slot),
      hueRank,
      state: lifecycleOf(slot),
      ordinal: ordinalsShown() ? ordinalChord(slot) : undefined,
      signal: adornmentsOf(slot).signal,
      wears: ownTheme(attire.outfit(pane)),
    };
  };
  const inksWorn = createMemo(() => themeVariables(wardrobe.wearing() ?? keyworkNight));
  const inksOf = (worn: Theme | undefined) => (worn === undefined ? inksWorn() : inksIn(worn));
  const frameInkOf = (signal: PaneSignal, worn?: Theme): string | undefined =>
    inksOf(worn)[signal === "critical" ? "--kw-error" : "--kw-terminal-yellow"];
  const signalClearerOf = (slot: PaneSlot): (() => void) | undefined => {
    const shown = settingShownBy(slot.spec);
    const setting = yard.settings().find((candidate) => candidate.id === shown?.id);
    if (shown?.signal === undefined || setting === undefined) return undefined;
    return () => yard.clearSignal(setting);
  };
  const shelfItems = createMemo((): ShelfItem[] =>
    focusedPaneHub()
      ? []
      : waitingOnTheShelf().map((entry) => {
          const slot = benched().find((held) => held.id === entry.id);
          return {
            id: entry.id,
            name: titleOf(entry),
            ordinal: entry.spawnRank + 1,
            why: entry.why,
            pinned: entry.pinned,
            state: slot === undefined ? "idle" : lifecycleOf(slot),
          };
        }),
  );
  const paneIds = createMemo<readonly PaneId[]>(
    (shown) =>
      keptInPlace(
        shown,
        [...slots(), ...benched(), ...away()].map((slot) => slot.id),
      ),
    [],
  );
  const shownRects = (): Map<PaneId, Rect> => {
    const town = seatedOnTheGround("ground");
    return new Map(
      slots().flatMap((slot) =>
        tabbedAway(slot.id) ? [] : [[slot.id, slot.id === town ? seats().town : slot.rect]],
      ),
    );
  };
  const shownOnPage = (): Map<PaneId, Rect> => {
    const { left, top } = stage?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return new Map(
      [...shownRects()].map(([id, rect]) => [id, { ...rect, x: rect.x + left, y: rect.y + top }]),
    );
  };
  const ordinalChord = (slot: PaneSlot): string | undefined =>
    slot.spawnRank < 9 ? keys.describe(`focus.pane${slot.spawnRank + 1}`) : undefined;
  const chainHintOn = (slot: PaneSlot): string | undefined =>
    chaining() && slot.focused && tiler.isOutside(slot.id) ? narrowChainHint : undefined;
  const hiddenByZoom = (): number =>
    tiler.zoomed() === undefined
      ? 0
      : tiler.panes().length - slots().length - benched().length - away().length;
  const slotOf = (id: PaneId): PaneSlot | undefined =>
    slots().find((slot) => slot.id === id) ??
    benched().find((slot) => slot.id === id) ??
    away().find((slot) => slot.id === id);
  const needsYouPaneOpen = () => slots().some((slot) => slot.spec.kind === "needs-you");
  const needsYouLine = (shown: boolean): StripLine | undefined =>
    stripLine({
      shown,
      count: props.needsYou.count(),
      head: props.needsYou.head(),
      paneOpen: needsYouPaneOpen(),
      hint: shell.keys.chord("needs-you.next"),
      where: props.needsYou.where,
    });
  const focusedProjection = (): SessionProjection =>
    tiler.focusedSpec()?.kind === "conversation"
      ? props.store.projection(focusedSession())
      : emptyProjection;
  const leaderLegend = (): LegendKey[] =>
    leaderLegendActs.flatMap(([action, word]) => {
      const key = afterTheLeader(keys.describe(action), keys.leader());
      return key === undefined ? [] : [{ key, word }];
    });
  const trayIn = (pane: PaneId) => {
    const open = overlay();
    return open?.kind === "tray" && open.pane === pane ? open : undefined;
  };
  const paletteOpen = () => {
    const open = overlay();
    return open?.kind === "palette" ? open : undefined;
  };
  const helpFooter = (): string[] => {
    const foreign = foreignActionsLine(keys.foreignActions());
    return [
      "rebind any of these in the keybindings section of ~/.keywork/keywork.json",
      ...(foreign === undefined ? [] : [foreign]),
    ];
  };

  const PaneSlotView = (view: { slot: PaneSlot }) => {
    const slot = () => view.slot;
    const pane = view.slot.id;
    const spec = createMemo(() => slot().spec);
    const focused = createMemo(() => slot().focused);
    const travels = (body: HTMLElement): void => {
      paneBodies.set(pane, body);
      onCleanup(() => {
        outsidePanes.closed(pane);
        if (paneBodies.get(pane) === body) paneBodies.delete(pane);
      });
    };
    const showedASetting = view.slot.spec.kind === "setting";
    onCleanup(() => {
      if (showedASetting && untrack(() => tiler.spec(pane)) === undefined) attire.forget(pane);
    });
    return (
      <div
        class="kw-slot"
        data-pane-id={slot().id}
        data-kind={slot().spec.kind}
        data-seat={ground()?.seatOf.get(slot().id)}
        data-lantern={yard.lanternOn(slot().spec) ? "" : undefined}
        data-floating={slot().floating === undefined ? undefined : ""}
        data-changing-layer={changingLayer() === slot().id ? "" : undefined}
        hidden={hiddenFromTheStage(slot().id) ? true : undefined}
        tabIndex={-1}
        style={{
          ...rectStyle(slot().rect),
          outline: "none",
          "--kw-float-z": slot().floating?.z,
        }}
      >
        <Show when={ordinalsShown()}>
          <OrdinalBadge chord={ordinalChord(slot())} />
        </Show>
        <PaneFrame
          ref={travels}
          name={titleOf(slot())}
          state={lifecycleOf(slot())}
          focused={slot().focused}
          chain={chainHintOn(slot())}
          spawnRank={slot().spawnRank}
          telemetry={adornmentsOf(slot()).telemetry}
          context={adornmentsOf(slot()).context}
          modeWord={adornmentsOf(slot()).modeWord}
          arc={adornmentsOf(slot()).arc}
          bot={
            steadIsTheFront
              ? creatureInTitle(adornmentsOf(slot()).bot, titleOf(slot()), creatureName)
              : adornmentsOf(slot()).bot
          }
          inference={adornmentsOf(slot()).inference}
          hueRank={adornmentsOf(slot()).hueRank}
          outfit={attire.outfit(slot().id)}
          marked={marks.has(slot().id)}
          pinned={slot().pinned}
          quiet={adornmentsOf(slot()).quiet}
          onGauge={gaugeOpener(slot())}
          onClose={() => requestClosePane(slot().id)}
          closeChord={keys.describe("pane.close")}
          ribbon={adornmentsOf(slot()).ribbon}
          agent={adornmentsOf(slot()).agent}
          agentColor={adornmentsOf(slot()).agentColor}
          tag={adornmentsOf(slot()).tag}
          signal={adornmentsOf(slot()).signal}
          signalWhy={adornmentsOf(slot()).signalWhy}
          onClearSignal={signalClearerOf(slot())}
          onTurnOver={attire.dressable(slot().id) ? () => turnOver(slot().id) : undefined}
          turnOverTitle={turnOverSays(slot().id)}
        >
          <DrawBoundary part="This pane">
            <Dynamic
              component={definitionOf(spec().kind).component}
              id={pane}
              spec={spec()}
              focused={focused()}
              shell={shell}
              onAction={(handler) => {
                const id = slot().id;
                localHandlers.set(id, handler);
                awaitingHandlers.get(id)?.();
                awaitingHandlers.delete(id);
                onCleanup(() => localHandlers.delete(id));
              }}
              guardClose={(guard) => onCleanup(closeGate.guard(slot().id, guard))}
            />
          </DrawBoundary>
          <Show when={trayIn(slot().id)}>
            {(tray) => (
              <PaneTray
                paneName={titleOf(slot())}
                commands={tray().commands}
                onDismiss={() => setOverlay(undefined)}
              />
            )}
          </Show>
        </PaneFrame>
        <Show when={slot().floating !== undefined}>
          <div class="kw-float-grip" aria-hidden="true" />
        </Show>
      </div>
    );
  };

  const stageView = (
    <div class="kw-stage" ref={stage} data-gesture={pointer().phase}>
      <For each={paneIds()}>
        {(id) => {
          const lastSlot = createMemo((previous) => slotOf(id) ?? previous, slotOf(id));
          return (
            <Show when={slotOf(id) !== undefined}>
              <PaneSlotView slot={lastSlot() as PaneSlot} />
            </Show>
          );
        }}
      </For>
      <Show when={hubTabs().length > 0}>
        <div
          class="kw-hub-tabs"
          role="tablist"
          aria-label="the hub's tiles"
          style={rectStyle(
            hub()?.tabsAt ?? { x: 0, y: 0, width: screen().width, height: hubTabsHeight },
          )}
        >
          <For each={hubTabs()}>
            {(tab) => (
              <button
                type="button"
                role="tab"
                class="kw-hub-tab"
                aria-selected={tab.active}
                onClick={() => act(tiler.focus(tab.id))}
              >
                {titleOfPane(tab.id)}
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={hiddenByZoom() > 0 && !focusedPaneHub()}>
        <ZoomBadge hidden={hiddenByZoom()} restore={keys.describe("pane.zoom")} />
      </Show>
      <Show when={arrangesItself() ? undefined : tiler.emptyMain(screen())}>
        {(rect) => (
          <div class="kw-slot kw-empty-main" style={rectStyle(rect())}>
            <p class="kw-empty">{keys.describe("pane.split")} opens a session here</p>
            <Show when={props.store.state.summaries.length === 0}>
              <FirstRun keys={shell.keys} />
            </Show>
          </div>
        )}
      </Show>
      <For each={scene().seams}>
        {(seam) => (
          <div
            class="kw-seam"
            data-axis={seam.axis}
            data-active={sameSeam(activeSeam(), seam) ? "" : undefined}
            style={rectStyle(seamZoneRect(seam, scene().seamReach))}
          />
        )}
      </For>
      <Show when={dragging()}>
        {(drag) => (
          <For each={dropZones()}>
            {([zone, rect]) => (
              <div
                class="kw-drop"
                data-zone={zone}
                data-hot={drag().over === zone ? "" : undefined}
                style={rectStyle(rect)}
              />
            )}
          </For>
        )}
      </Show>
    </div>
  );

  return (
    <div
      class="kw-workspace"
      ref={workspaceRoot}
      data-front={onTheGround() ? "ground" : undefined}
      data-leader={leaderArmed() ? "" : undefined}
      style={{ "--kw-quiet-room": onTheGround() ? `${seats().town.width}px` : undefined }}
    >
      <Show when={!onTheGround()}>
        <TopBar
          mode={topBar.mode()}
          home={steadIsTheFront ? profile.name : undefined}
          homeSays={props.goHome === undefined ? undefined : homeWords.mark}
          attention={needsYouLine(true)}
          outside={tiler.outside().length}
          keys={keys}
          onHome={() =>
            props.goHome === undefined ? target.summon(steadPane.kind) : props.goHome()
          }
          onNextNeed={() => target.nextNeedsYou()}
          onGoTo={() => target.openPalette()}
          onCommands={() => target.openPalette("/")}
          onBringInside={() => target.bringPanesInside()}
          onKeys={() => target.toggleHelp()}
        />
      </Show>
      <div class="kw-workspace-row">
        <Yard
          on={yard.control.on()}
          settings={besideTheHub()}
          heldBack={yard.heldBack()}
          foldedAway={yard.foldedAway()}
          inside={yard.inside()}
          withdrawn={yard.withdrawn}
          card={yard.card()}
          railActive={yard.control.railActive()}
          reducedMotion={yard.reducedMotion()}
          shell={shell}
          ownerOf={yard.ownerOf}
          panels={yard.panels}
          lineage={yard.lineage}
          view={yard.control.view()}
          railAt={yard.control.railAt()}
          onEnter={enterFromTheYard}
          opensOutside={standsAsHub()}
          onAnswer={yard.answer}
          onClearSignal={yard.clearSignal}
          outfitOf={(setting) => attire.outfit(satellitePaneId(setting))}
          onTurnOver={(setting) => turnOver(satellitePaneId(setting))}
          turnOverSays={(setting) => turnOverSays(satellitePaneId(setting))}
          onOpen={yard.open}
          onInteract={yard.interacted}
          onToggleView={yard.control.toggleView}
          onWalk={yard.walkFrom}
          onRestore={yard.restore}
          onRailLeft={yard.control.railLeftFor}
          onReturn={yard.control.leaveRail}
        >
          {stageView}
        </Yard>
        <Show when={feedInTheConsole()} keyed>
          {(feed) => (
            <Show
              when={!onTheGround() || seats().feed !== undefined}
              fallback={
                <Show when={seats().rows}>
                  {(seat) => (
                    <div class="kw-ground-rows" style={rectStyle(seat())}>
                      <TrustCard trust={trust} chord={shell.keys.chord("trust.workspace")} />
                      <FeedRows
                        shell={homeOfTheFeed()}
                        most={frontLook.rows.shown}
                        keys={feedKeys}
                        looked={lookingAtColumn()}
                        say={say}
                      />
                    </div>
                  )}
                </Show>
              }
            >
              <FeedColumn
                feed={feed}
                keys={feedKeys}
                looked={lookingAtColumn()}
                reducedMotion={yard.reducedMotion()}
                creatures={() => homeOfTheFeed().client.creatures()}
                nameOf={(creature) => shell.creatureNames?.nameOf(creature)}
                host={props.host}
                places={steadPlaces}
                standsOut={standsOutAsAWindow}
                seat={onTheGround() ? seats().feed : undefined}
                leader={leaderArmed()}
                lead={
                  <Show when={onTheGround()}>
                    <TrustCard trust={trust} chord={shell.keys.chord("trust.workspace")} />
                  </Show>
                }
                chordsOf={(action) => keys.describeAll(action)}
                say={say}
              />
            </Show>
          )}
        </Show>
      </div>
      <PaneShelf
        items={shelfItems()}
        hint={keys.describe("pane.unshelve")}
        onReturn={(id) => act(tiler.focus(id))}
      />
      <Show when={!onTheGround() || feedInTheConsole() === undefined}>
        <TrustCard trust={trust} chord={shell.keys.chord("trust.workspace")} />
      </Show>
      <OpenFailureCard
        notice={props.openFailure}
        onConnect={() => onboarding.connect(props.workspace)}
      />
      <ModelSetupDialog
        controller={onboarding}
        host={props.host}
        retry={() => props.openFailure?.retry()}
      />
      <Show when={props.appFault}>{(fault) => <AppFaultCard fault={fault()} />}</Show>
      <Show
        when={onTheGround()}
        fallback={
          <>
            <NeedsYouStrip line={needsYouLine(strip.shown() && topBar.mode() !== "attention")} />
            <StatusLine
              serverLabel={standingLine(props.standing, props.serverLabel)}
              serverLost={isLost(props.standing)}
              folder={props.workspace}
              model={inferenceWords(props.store.controlsOf(focusedSession()))}
              projection={focusedProjection()}
              usage={telemetry(
                focusedProjection(),
                props.store.controls.readings(focusedSession()).cost,
              )}
              preset={props.store.controls.state.preset}
              trust={trustStatusItem(trust, shell.keys.chord("trust.workspace"))}
              leader={leaderArmed() ? keys.leader() : undefined}
              chain={chaining() ? chainHint(keys) : undefined}
              notice={notice()}
              gap={props.store.state.gap}
              lost={props.store.state.lost}
              update={update}
              topBar={topBar}
            />
          </>
        }
      >
        <QuietLine
          warn={
            isLost(props.standing) ? standingLine(props.standing, props.serverLabel) : undefined
          }
          leader={leaderArmed() ? keys.leader() : undefined}
          legend={leaderLegend()}
          chain={chaining() ? chainHint(keys) : undefined}
          notice={notice()}
          gap={props.store.state.gap}
          lost={props.store.state.lost}
          update={update}
        />
      </Show>
      <Switch>
        <Match when={paletteOpen()}>
          {(open) => (
            <Palette
              registry={registry}
              scope={open().scope}
              initialQuery={open().query}
              keys={keys}
              recall={(mode) => rememberedPalettes.get(mode)}
              remembered={open().remembered}
              onRemember={(state) => rememberedPalettes.set(paletteModeOf(state.query), state)}
              onDismiss={() => setOverlay(undefined)}
            />
          )}
        </Match>
        <Match when={overlay()?.kind === "help"}>
          <HelpOverlay
            sections={helpSections(keys, bindingHelp, actionScopes)}
            leader={keys.leader()}
            footer={helpFooter()}
            onDismiss={() => setOverlay(undefined)}
          />
        </Match>
      </Switch>
    </div>
  );
}

export const layerChangeMs = 160;

export const noFeedHere = "this console has no feed";

type ThemedSetting = Pick<Setting, "id" | "creature" | "sessionId">;

const inksByTheme = new WeakMap<Theme, ThemeVariables>();

function inksIn(theme: Theme): ThemeVariables {
  const inks = inksByTheme.get(theme) ?? themeVariables(theme);
  inksByTheme.set(theme, inks);
  return inks;
}

function settingsOfItsSet(item: FeedItem): string[] {
  return item.set?.things.flatMap((thing) => thing.setting ?? []) ?? [];
}

function markedNotice(count: number): string {
  const carry = count === 1 ? "carries" : "carry";
  return `marked · ${paneCount(count)} ${carry} the mark · theme-marked dresses them`;
}

function stripNotice(shown: boolean, paneChord: string | undefined): string {
  if (shown) return "needs-you strip shown";
  return paneChord === undefined
    ? "needs-you strip hidden"
    : `needs-you strip hidden · ${paneChord} still lists everything`;
}

function stripBesideTheTopBarNotice(shown: boolean): string {
  const strip = shown ? "the strip comes back" : "the strip stays hidden";
  return `the top bar shows what needs you · ${strip} when it shows something else`;
}

function paneCount(count: number): string {
  return `${count} ${count === 1 ? "pane" : "panes"}`;
}

function followKeyboardInPanes(
  stage: HTMLElement,
  follow: (event: FocusEvent) => void,
): () => void {
  return everyWindow((realm) => {
    const panes = realm === windowOf(stage) ? stage : realm.document;
    panes.addEventListener("focusin", follow as EventListener);
    return () => panes.removeEventListener("focusin", follow as EventListener);
  });
}

function isBareEscape(event: KeyboardEvent): boolean {
  const held = event.ctrlKey || event.altKey || event.metaKey || event.shiftKey;
  return event.key === "Escape" && !held && !event.isComposing;
}

function workspaceOwnsKey(workspace: HTMLElement | undefined, target: Element): boolean {
  const owner = target.closest(".kw-workspace");
  return owner === null || owner === workspace;
}

function trustStatusItem(trust: TrustFlow, chord: string): string | undefined {
  const state = trust.state();
  if (state.kind === "restarting") {
    return state.attached === true
      ? "trust recorded · waiting on the attached server"
      : "restarting the server with trust recorded";
  }
  if (state.kind === "stale") return "trust recorded · the attached server needs a restart";
  return trust.untrusted() ? `untrusted · ${chord} trusts` : undefined;
}

function keptInPlace(shown: readonly PaneId[], now: readonly PaneId[]): readonly PaneId[] {
  const kept = shown.filter((id) => now.includes(id));
  const added = now.filter((id) => !kept.includes(id));
  return added.length === 0 && kept.length === shown.length ? shown : [...kept, ...added];
}

function rectStyle(rect: { x: number; y: number; width: number; height: number }) {
  return {
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  };
}

function restoredState(storage: Pick<Storage, "getItem"> | undefined, key: string) {
  const raw = storage?.getItem(key);
  if (raw === null || raw === undefined) return undefined;
  try {
    return parseTilerState(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function localStorageOrNone(): Storage | undefined {
  try {
    return typeof localStorage === "object" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}
